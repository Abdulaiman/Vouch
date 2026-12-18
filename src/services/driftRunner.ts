import {
  evaluateGoalStatus,
  evaluateJiraState,
  evaluateJqlTripwire,
  evaluateSpecSection,
  propagateVerdicts,
  type GoalStatusExpected,
  type JiraStateExpected,
  type JqlTripwireExpected,
  type SpecSectionExpected,
} from '../engine/evaluators';
import { computeExposureSummary } from '../engine/exposure';
import { findSectionBySlugOrHeading, parseConfluenceSections, parseMarkdownSections } from '../engine/sectionDiff';
import { getConfluencePage, probeConfluence } from '../atlassian/confluenceClient';
import { getJiraIssue, searchJiraByJql } from '../atlassian/jiraClient';
import { fetchIssueGraphContext, fetchPageOwnerGraphContext } from '../atlassian/twgAdapter';
import {
  appendAuditLedger,
  getSiteMeta,
  listAttestations,
  listAuditLedger,
  listBindings,
  listPolicySpecs,
  listQuestionnaireItems,
  listQuestionnaires,
  saveSiteMeta,
  upsertAttestation,
  upsertBinding,
  upsertPolicySpec,
} from '../db/repository';
import type { EvidenceBinding, GraphSourceMode, PolicySpec, Verdict } from '../types';

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function runDriftEvaluation(params: {
  cloudId: string;
  actorId: string;
  actorName: string;
  recordLedgerChanges?: boolean;
}): Promise<{
  evaluatedCount: number;
  changedVerdicts: number;
  graphSourceMode: GraphSourceMode;
  exposedArrUsd: number;
  exposedCustomers: number;
}> {
  const now = Date.now();
  const [meta, specs, attestations, bindings, questionnaires, items] = await Promise.all([
    getSiteMeta(),
    listPolicySpecs(),
    listAttestations(),
    listBindings(),
    listQuestionnaires(),
    listQuestionnaireItems(),
  ]);

  if (attestations.length === 0) {
    return {
      evaluatedCount: 0,
      changedVerdicts: 0,
      graphSourceMode: meta.graphSourceMode,
      exposedArrUsd: 0,
      exposedCustomers: 0,
    };
  }

  // Probe Confluence & refresh linked Confluence pages once per page
  const confProbe = await probeConfluence();
  const specById = new Map<string, PolicySpec>(specs.map((s) => [s.specId, s]));
  let graphSourceMode: GraphSourceMode = 'REST_FALLBACK';
  const orphanedAtts = new Set<string>();

  if (confProbe.available) {
    for (const spec of specs) {
      if (!spec.confluencePageId) continue;
      const page = await getConfluencePage(spec.confluencePageId);
      if (!page) continue;

      const sections = parseConfluenceSections(page.storageValue);
      const updatedSpec: PolicySpec = {
        ...spec,
        title: page.title || spec.title,
        confluenceVersion: page.versionNumber,
        sections,
        updatedAt: now,
      };
      specById.set(spec.specId, updatedSpec);
      await upsertPolicySpec(updatedSpec);

      const ownerCtx = await fetchPageOwnerGraphContext(params.cloudId, spec.confluencePageId);
      if (ownerCtx.sourceMode === 'TEAMWORK_GRAPH_LIVE') {
        graphSourceMode = 'TEAMWORK_GRAPH_LIVE';
      }
    }
  }

  // Batch cache Jira issue lookups + TWG context across bindings
  const jiraCache = new Map<string, Awaited<ReturnType<typeof getJiraIssue>>>();
  const twgIssueCache = new Map<string, Awaited<ReturnType<typeof fetchIssueGraphContext>>>();
  const jqlCache = new Map<string, Awaited<ReturnType<typeof searchJiraByJql>>>();

  const updatedBindings: EvidenceBinding[] = [];

  for (const b of bindings) {
    let nextVerdict: Verdict = b.verdict;
    let detailMessage = b.detailMessage;
    let observedText = b.observedText;
    let observedJson = b.observedJson;

    if (b.kind === 'JIRA_STATE') {
      const expected = safeJson<JiraStateExpected>(b.expectedJson, {
        expectedStatusCategory: 'Done',
      });
      let issue = jiraCache.get(b.targetRef);
      if (issue === undefined) {
        issue = await getJiraIssue(b.targetRef);
        jiraCache.set(b.targetRef, issue);
      }

      if (!issue) {
        const res = evaluateJiraState(expected, {
          issueKey: b.targetRef,
          statusName: 'Missing',
          statusCategory: 'Missing',
          unavailable: true,
        });
        nextVerdict = res.verdict;
        detailMessage = res.detailMessage;
        observedText = 'Unavailable';
      } else {
        let twg = twgIssueCache.get(issue.key);
        if (!twg) {
          twg = await fetchIssueGraphContext(params.cloudId, issue.id, issue.key);
          twgIssueCache.set(issue.key, twg);
        }
        if (twg.sourceMode === 'TEAMWORK_GRAPH_LIVE') {
          graphSourceMode = 'TEAMWORK_GRAPH_LIVE';
        }
        const res = evaluateJiraState(expected, {
          issueKey: issue.key,
          statusName: issue.statusName,
          statusCategory: issue.statusCategory,
          reopenedChildKeys: twg.reopenedChildKeys,
        });
        nextVerdict = res.verdict;
        detailMessage = res.detailMessage;
        observedText = `${issue.statusName} (${issue.statusCategory})`;
        observedJson = JSON.stringify({
          statusName: issue.statusName,
          statusCategory: issue.statusCategory,
          reopenedChildKeys: twg.reopenedChildKeys,
        });
      }
    } else if (b.kind === 'JQL_TRIPWIRE') {
      const expected = safeJson<JqlTripwireExpected>(b.expectedJson, {
        jql: b.targetRef,
        maxAllowed: 0,
      });
      let issues = jqlCache.get(expected.jql);
      if (!issues) {
        issues = await searchJiraByJql(expected.jql, 10);
        jqlCache.set(expected.jql, issues);
      }
      const res = evaluateJqlTripwire(expected, {
        matchCount: issues.length,
        matchedKeys: issues.map((i) => i.key),
      });
      nextVerdict = res.verdict;
      detailMessage = res.detailMessage;
      observedText = `${issues.length} match(es)`;
      observedJson = JSON.stringify({
        matchCount: issues.length,
        matchedKeys: issues.map((i) => i.key),
      });
    } else if (b.kind === 'SPEC_SECTION') {
      const expected = safeJson<SpecSectionExpected>(b.expectedJson, {
        specId: b.targetRef.split('#')[0] ?? '',
        sectionSlug: b.targetRef.split('#')[1] ?? '',
        pinnedSha256: '',
      });
      const spec = specById.get(expected.specId);
      const secList = spec
        ? spec.sections.length > 0
          ? spec.sections
          : parseMarkdownSections(spec.contentMarkdown)
        : [];
      const foundSec = findSectionBySlugOrHeading(secList, expected.sectionSlug);
      const sourceLabel = spec?.confluencePageId
        ? `Confluence "${spec.title}" (v${spec.confluenceVersion ?? 1})`
        : `Policy Spec "${spec?.title ?? expected.specId}"`;

      const res = evaluateSpecSection(expected, b.pinnedText, {
        liveText: foundSec ? foundSec.rawText : null,
        sectionFound: Boolean(foundSec),
        sourceLabel,
      });
      nextVerdict = res.verdict;
      detailMessage = res.detailMessage;
      observedText = foundSec ? foundSec.rawText : '(Section removed)';
      observedJson = JSON.stringify({
        liveSha256: res.liveHash,
        sectionFound: Boolean(foundSec),
      });
    } else if (b.kind === 'GOAL_STATUS') {
      const expected = safeJson<GoalStatusExpected>(b.expectedJson, {
        goalAri: b.targetRef,
        goalName: b.targetLabel,
      });
      // Look up any cached TWG issue goals or use observed state if simulated
      let goalState = 'ON_TRACK';
      let goalAvail = false;
      for (const twg of twgIssueCache.values()) {
        const g = twg.goals.find(
          (item) => item.id === expected.goalAri || item.name === expected.goalName
        );
        if (g) {
          goalState = g.state;
          goalAvail = true;
          break;
        }
      }
      const res = evaluateGoalStatus(expected, {
        available: goalAvail,
        status: goalState,
      });
      nextVerdict = res.verdict;
      detailMessage = res.detailMessage;
      observedText = goalAvail ? goalState : 'TWG Goal not linked (skipped)';
    }

    const updatedBinding: EvidenceBinding = {
      ...b,
      observedText,
      observedJson,
      verdict: nextVerdict,
      detailMessage,
      lastChecked: now,
    };
    updatedBindings.push(updatedBinding);
    await upsertBinding(updatedBinding);
  }

  const propagated = propagateVerdicts(attestations, updatedBindings, now, orphanedAtts);
  let changedVerdicts = 0;

  const updatedAttestations = [];
  for (const att of attestations) {
    const next = propagated.get(att.id);
    if (!next) {
      updatedAttestations.push(att);
      continue;
    }
    if (next.verdict !== att.verdict) {
      changedVerdicts++;
      const updated = { ...att, verdict: next.verdict };
      updatedAttestations.push(updated);
      await upsertAttestation(updated);
      if (params.recordLedgerChanges !== false) {
        await appendAuditLedger({
          attestationId: att.id,
          eventType: `VERDICT_${next.verdict}`,
          actorId: params.actorId,
          actorName: params.actorName,
          payload: {
            previousVerdict: att.verdict,
            nextVerdict: next.verdict,
            reasons: next.reasons,
          },
          createdAt: now,
        });
      }
    } else {
      updatedAttestations.push(att);
    }
  }

  const ledger = await listAuditLedger();
  const exposure = computeExposureSummary(
    updatedAttestations,
    updatedBindings,
    questionnaires,
    items,
    ledger
  );

  await saveSiteMeta({
    ...meta,
    hasConfluence: confProbe.available,
    hasTwg: graphSourceMode === 'TEAMWORK_GRAPH_LIVE',
    graphSourceMode,
    lastEvalAt: now,
  });

  return {
    evaluatedCount: updatedBindings.length,
    changedVerdicts,
    graphSourceMode,
    exposedArrUsd: exposure.totalExposedArrUsd,
    exposedCustomers: exposure.totalExposedCustomers,
  };
}

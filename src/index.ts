import { Queue } from '@forge/events';
import Resolver from '@forge/resolver';
import {
  getConfluencePage,
  markdownToSimpleConfluenceStorage,
  probeConfluence,
  updateConfluencePage,
} from './atlassian/confluenceClient';
import {
  addJiraComment,
  addJiraLabel,
  getCurrentUser,
  listJiraProjects,
  searchJiraByJql,
} from './atlassian/jiraClient';
import {
  appendAuditLedger,
  areWebhooksSuppressed,
  getSiteMeta,
  listAttestations,
  listAuditLedger,
  listBindings,
  listPolicySpecs,
  listQuestionnaireItems,
  listQuestionnaires,
  saveSiteMeta,
  suppressWebhooks,
  upsertBinding,
  upsertPolicySpec,
} from './db/repository';
import { ensureSchema } from './db/schema';
import { scanAutoBindSuggestions } from './engine/autoBind';
import { computeBlastRadius, computeExposureSummary } from './engine/exposure';
import { verifyHashChain } from './engine/ledger';
import { matchSecurityQuestions } from './engine/matcher';
import {
  findSectionBySlugOrHeading,
  normalizeClauseText,
  parseMarkdownSections,
  sha256Hex,
} from './engine/sectionDiff';
import {
  handleFindVerifiedAnswer,
  handleInspectExposureAndImpact,
  handleRecordQuestionnaireResponse,
  handleRequestOrApplyReattestation,
} from './services/actions';
import { runDriftEvaluation } from './services/driftRunner';
import {
  resetNorthwindDemo,
  seedNorthwindDemo,
  simulateEngineeringDrift,
} from './services/seeder';
import type { AutoBindSuggestion, EvidenceBinding } from './types';

function extractCloudId(context: unknown): string {
  const ctx = context as
    | { cloudId?: string; installContext?: string; siteUrl?: string }
    | undefined;
  if (ctx?.cloudId) return ctx.cloudId;
  if (ctx?.installContext) {
    const parts = ctx.installContext.split('/');
    const last = parts[parts.length - 1];
    if (last) return last;
  }
  return 'unknown-cloud-id';
}

const resolver = new Resolver();

resolver.define('getDashboard', async ({ context }) => {
  await ensureSchema();
  const [
    meta,
    projects,
    confProbe,
    specs,
    attestations,
    bindings,
    questionnaires,
    questionnaireItems,
    ledger,
  ] = await Promise.all([
    getSiteMeta(),
    listJiraProjects(),
    probeConfluence(),
    listPolicySpecs(),
    listAttestations(),
    listBindings(),
    listQuestionnaires(),
    listQuestionnaireItems(),
    listAuditLedger(),
  ]);

  const exposure = computeExposureSummary(
    attestations,
    bindings,
    questionnaires,
    questionnaireItems,
    ledger
  );
  const chainCheck = verifyHashChain(ledger);

  const selectedProjectKey =
    meta.selectedProjectKey && projects.some((p) => p.key === meta.selectedProjectKey)
      ? meta.selectedProjectKey
      : projects[0]?.key ?? null;

  const selectedSpaceKey =
    meta.selectedSpaceKey &&
    confProbe.spaces.some((s) => s.key === meta.selectedSpaceKey)
      ? meta.selectedSpaceKey
      : confProbe.spaces[0]?.key ?? null;

  const ctxObj = context as { siteUrl?: string } | undefined;

  return {
    siteBaseUrl: ctxObj?.siteUrl ?? '',
    hasConfluence: confProbe.available,
    hasTwg: meta.hasTwg,
    graphSourceMode: meta.graphSourceMode,
    selectedProjectKey,
    selectedSpaceKey,
    projects: projects.map((p) => ({ key: p.key, name: p.name })),
    spaces: confProbe.spaces.map((s) => ({ id: s.id, key: s.key, name: s.name })),
    specs,
    attestations,
    bindings,
    questionnaires,
    questionnaireItems,
    exposure,
    ledger: ledger.slice(-40).reverse(),
    chainCheck,
    lastEvalAt: meta.lastEvalAt,
  };
});

resolver.define(
  'seedDemo',
  async ({ payload, context }: { payload?: { projectKey?: string; spaceKey?: string }; context: unknown }) => {
    const cloudId = extractCloudId(context);
    return seedNorthwindDemo({
      cloudId,
      projectKey: payload?.projectKey,
      spaceKey: payload?.spaceKey,
    });
  }
);

resolver.define('simulateDrift', async ({ context }) => {
  const cloudId = extractCloudId(context);
  return simulateEngineeringDrift({ cloudId });
});

resolver.define('resetDemo', async () => {
  return resetNorthwindDemo();
});

resolver.define('reverifyAll', async ({ context }) => {
  const cloudId = extractCloudId(context);
  const user = await getCurrentUser();
  return runDriftEvaluation({
    cloudId,
    actorId: user.accountId,
    actorName: user.displayName,
    recordLedgerChanges: true,
  });
});

resolver.define(
  'updatePolicySpec',
  async ({
    payload,
    context,
  }: {
    payload?: { specId: string; contentMarkdown: string };
    context: unknown;
  }) => {
    if (!payload?.specId || typeof payload.contentMarkdown !== 'string') {
      throw new Error('specId and contentMarkdown are required.');
    }
    const cloudId = extractCloudId(context);
    const [user, specs] = await Promise.all([getCurrentUser(), listPolicySpecs()]);
    const existing = specs.find((s) => s.specId === payload.specId);
    if (!existing) {
      throw new Error(`Policy spec ${payload.specId} not found.`);
    }

    await suppressWebhooks(12000);
    try {
      const updatedSections = parseMarkdownSections(payload.contentMarkdown);
      let nextVer = existing.confluenceVersion;
      if (existing.confluencePageId) {
        const livePage = await getConfluencePage(existing.confluencePageId);
        const confVer = await updateConfluencePage({
          pageId: existing.confluencePageId,
          title: livePage?.title ?? existing.title,
          storageHtml: markdownToSimpleConfluenceStorage(payload.contentMarkdown),
          nextVersion: (livePage?.versionNumber ?? existing.confluenceVersion ?? 1) + 1,
        });
        if (confVer) nextVer = confVer;
      }

      await upsertPolicySpec({
        ...existing,
        contentMarkdown: payload.contentMarkdown,
        sections: updatedSections,
        confluenceVersion: nextVer,
        updatedAt: Date.now(),
      });

      await appendAuditLedger({
        attestationId: 'PROGRAM',
        eventType: 'POLICY_SPEC_EDITED',
        actorId: user.accountId,
        actorName: user.displayName,
        payload: { specId: existing.specId, title: existing.title },
      });

      return runDriftEvaluation({
        cloudId,
        actorId: user.accountId,
        actorName: user.displayName,
        recordLedgerChanges: true,
      });
    } finally {
      await suppressWebhooks(3000);
    }
  }
);

resolver.define(
  'matchQuestions',
  async ({ payload }: { payload?: { questionsText: string } }) => {
    const lines = (payload?.questionsText ?? '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean);

    const [attestations, bindings] = await Promise.all([
      listAttestations(),
      listBindings(),
    ]);

    return lines.map((rawQuestion) => {
      const matches = matchSecurityQuestions(rawQuestion, attestations, 3);
      const top = matches[0];
      if (!top) {
        return {
          rawQuestion,
          matched: false,
          attestationId: null,
          canonicalQuestion: null,
          domain: null,
          score: 0,
          verdict: 'UNMATCHED',
          usable: false,
          answerText: null,
          frameworkRefs: null,
          blockReason: 'No matching security attestation found.',
        };
      }

      const att = top.attestation;
      const usable = att.verdict === 'VERIFIED';
      const broken = bindings.filter(
        (b) => b.attestationId === att.id && b.verdict !== 'VERIFIED'
      );

      return {
        rawQuestion,
        matched: true,
        attestationId: att.id,
        canonicalQuestion: att.canonicalQuestion,
        domain: att.domain,
        score: top.score,
        verdict: att.verdict,
        usable,
        answerText: usable ? att.answerText : null,
        frameworkRefs: att.frameworkRefs,
        blockReason: usable
          ? null
          : broken.map((b) => b.detailMessage).join(' | ') ||
            `Attestation is ${att.verdict}.`,
      };
    });
  }
);

resolver.define(
  'recordQuestionnaire',
  async ({
    payload,
  }: {
    payload?: {
      customer: string;
      arrUsd: number;
      attestationIds: string;
      dealIssueKey?: string;
    };
  }) => {
    return handleRecordQuestionnaireResponse({
      customer: payload?.customer || 'Unnamed Customer',
      arrUsd: Number(payload?.arrUsd ?? 0),
      attestationIds: payload?.attestationIds ?? '',
      dealIssueKey: payload?.dealIssueKey,
      channel: 'UI',
    });
  }
);

resolver.define(
  'reattestAction',
  async ({
    payload,
    context,
  }: {
    payload?: {
      attestationId: string;
      mode: 'REQUEST_TASK' | 'REPIN';
      reason?: string;
      newAnswerText?: string;
    };
    context: unknown;
  }) => {
    if (!payload?.attestationId) {
      throw new Error('attestationId is required.');
    }
    return handleRequestOrApplyReattestation({
      cloudId: extractCloudId(context),
      attestationId: payload.attestationId,
      mode: payload.mode,
      reason: payload.reason,
      newAnswerText: payload.newAnswerText,
    });
  }
);

resolver.define('scanAutoBind', async () => {
  const [meta, projects, attestations, bindings, specs] = await Promise.all([
    getSiteMeta(),
    listJiraProjects(),
    listAttestations(),
    listBindings(),
    listPolicySpecs(),
  ]);

  const projectKey = meta.selectedProjectKey ?? projects[0]?.key ?? null;
  const issues = projectKey
    ? await searchJiraByJql(`project = "${projectKey}" ORDER BY updated DESC`, 25)
    : [];

  // Exclude open remediation tasks so Auto-Bind discovers verified engineering controls only
  const controlIssues = issues.filter(
    (i) =>
      !i.labels.includes('vouch-reattestation') &&
      !i.summary.startsWith('[Vouch Re-Attest]') &&
      i.statusCategory.toLowerCase() === 'done'
  );

  const suggestions = scanAutoBindSuggestions(
    attestations,
    bindings,
    controlIssues.map((i) => ({
      key: i.key,
      summary: i.summary,
      statusCategory: i.statusCategory,
      labels: i.labels,
    })),
    specs
  );

  return {
    scannedIssues: controlIssues.length,
    scannedSpecs: specs.length,
    suggestions,
  };
});

resolver.define(
  'applyAutoBind',
  async ({
    payload,
    context,
  }: {
    payload?: { suggestions: AutoBindSuggestion[] };
    context: unknown;
  }) => {
    const selected = payload?.suggestions ?? [];
    const [user, specs] = await Promise.all([getCurrentUser(), listPolicySpecs()]);
    const now = Date.now();
    let addedCount = 0;

    for (const s of selected) {
      if (s.kind === 'JIRA_STATE') {
        const b: EvidenceBinding = {
          id: `b-auto-${s.attestationId}-${s.targetRef}`,
          attestationId: s.attestationId,
          kind: 'JIRA_STATE',
          targetRef: s.targetRef,
          targetLabel: s.targetLabel,
          expectedJson: JSON.stringify({ expectedStatusCategory: 'Done' }),
          observedJson: JSON.stringify({}),
          pinnedText: 'Done',
          observedText: 'Pending evaluation',
          verdict: 'VERIFIED',
          detailMessage: 'Auto-bound via Vouch Scanner.',
          lastChecked: now,
        };
        await upsertBinding(b);
        addedCount++;
      } else if (s.kind === 'SPEC_SECTION') {
        const [specId, slug] = s.targetRef.split('#');
        const spec = specs.find((sp) => sp.specId === specId);
        const sec = spec ? findSectionBySlugOrHeading(spec.sections, slug ?? '') : undefined;
        const rawText = sec?.rawText ?? '';
        const hash = sha256Hex(normalizeClauseText(rawText));
        const b: EvidenceBinding = {
          id: `b-auto-${s.attestationId}-${specId}-${slug}`,
          attestationId: s.attestationId,
          kind: 'SPEC_SECTION',
          targetRef: s.targetRef,
          targetLabel: s.targetLabel,
          expectedJson: JSON.stringify({ specId, sectionSlug: slug, pinnedSha256: hash }),
          observedJson: JSON.stringify({ liveSha256: hash, sectionFound: Boolean(sec) }),
          pinnedText: rawText,
          observedText: rawText,
          verdict: 'VERIFIED',
          detailMessage: 'Auto-bound policy clause via Vouch Scanner.',
          lastChecked: now,
        };
        await upsertBinding(b);
        addedCount++;
      }
    }

    if (addedCount > 0) {
      await appendAuditLedger({
        attestationId: 'PROGRAM',
        eventType: 'AUTOBIND_APPLIED',
        actorId: user.accountId,
        actorName: user.displayName,
        payload: { addedCount },
        createdAt: now,
      });
      await runDriftEvaluation({
        cloudId: extractCloudId(context),
        actorId: user.accountId,
        actorName: user.displayName,
        recordLedgerChanges: true,
      });
    }

    return { addedCount };
  }
);

resolver.define(
  'getIssueImpact',
  async ({ payload }: { payload?: { issueKey?: string } }) => {
    await ensureSchema();
    const issueKey = payload?.issueKey ?? '';
    if (!issueKey) {
      return {
        targetRef: '',
        impactedAttestations: [],
        exposedCustomers: [],
        totalExposedArrUsd: 0,
      };
    }
    const [attestations, bindings, questionnaires, items] = await Promise.all([
      listAttestations(),
      listBindings(),
      listQuestionnaires(),
      listQuestionnaireItems(),
    ]);
    return computeBlastRadius(issueKey, attestations, bindings, questionnaires, items);
  }
);

resolver.define(
  'getPageImpact',
  async ({ payload }: { payload?: { contentId?: string } }) => {
    await ensureSchema();
    const contentId = String(payload?.contentId ?? '');
    if (!contentId) {
      return {
        targetRef: '',
        impactedAttestations: [],
        exposedCustomers: [],
        totalExposedArrUsd: 0,
      };
    }
    const [specs, attestations, bindings, questionnaires, items] = await Promise.all([
      listPolicySpecs(),
      listAttestations(),
      listBindings(),
      listQuestionnaires(),
      listQuestionnaireItems(),
    ]);
    const matchingSpec = specs.find((s) => s.confluencePageId === contentId);
    const targetRef = matchingSpec ? matchingSpec.specId : contentId;
    return computeBlastRadius(targetRef, attestations, bindings, questionnaires, items);
  }
);

export const uiHandler = resolver.getDefinitions();

interface ActionInvocationEvent {
  context?: {
    moduleKey?: string;
    cloudId?: string;
    installContext?: string;
  };
  payload?: Record<string, unknown> & {
    context?: {
      moduleKey?: string;
      cloudId?: string;
    };
  };
  actionKey?: string;
  [key: string]: unknown;
}

export async function actionHandler(event: ActionInvocationEvent, context?: unknown) {
  await ensureSchema();
  const moduleKey =
    (context as { moduleKey?: string } | undefined)?.moduleKey ??
    event.context?.moduleKey ??
    event.payload?.context?.moduleKey ??
    event.actionKey ??
    '';

  const inputs = (event.payload ?? event) as Record<string, unknown>;
  const cloudId = extractCloudId(context ?? event.context ?? event.payload?.context);

  switch (moduleKey) {
    case 'find-verified-answer':
      return handleFindVerifiedAnswer({
        question: String(inputs.question ?? ''),
        customer: inputs.customer ? String(inputs.customer) : undefined,
      });

    case 'inspect-exposure-and-impact':
      return handleInspectExposureAndImpact({
        targetRef: String(inputs.targetRef ?? 'ALL'),
      });

    case 'record-questionnaire-response':
      return handleRecordQuestionnaireResponse({
        customer: String(inputs.customer ?? ''),
        arrUsd: Number(inputs.arrUsd ?? 0),
        attestationIds: String(inputs.attestationIds ?? ''),
        dealIssueKey: inputs.dealIssueKey ? String(inputs.dealIssueKey) : undefined,
        channel: 'MCP',
      });

    case 'request-or-apply-reattestation':
      return handleRequestOrApplyReattestation({
        cloudId,
        attestationId: String(inputs.attestationId ?? ''),
        mode: String(inputs.mode ?? 'REQUEST_TASK'),
        reason: inputs.reason ? String(inputs.reason) : undefined,
        newAnswerText: inputs.newAnswerText ? String(inputs.newAnswerText) : undefined,
      });

    default:
      return {
        error: `Unknown Vouch action moduleKey: "${moduleKey}"`,
      };
  }
}

export async function triggerHandler(event: Record<string, unknown>, context: unknown) {
  try {
    if (await areWebhooksSuppressed()) {
      return;
    }
    const cloudId = extractCloudId(context);
    const issue = event.issue as { key?: string } | undefined;
    const content = event.content as { id?: string } | undefined;
    const eventType = String(event.eventType ?? 'product-trigger');

    const queue = new Queue({ key: 'drift-eval-queue' });
    await queue.push({
      body: {
        cloudId,
        issueKey: issue?.key ?? null,
        pageId: content?.id ? String(content.id) : null,
        eventType,
      },
    });
  } catch (err) {
    console.error('Vouch trigger enqueue failed:', err);
  }
}

export async function asyncHandler(
  event: { body?: { cloudId?: string; issueKey?: string | null; pageId?: string | null } },
  context: unknown
) {
  await ensureSchema();
  if (await areWebhooksSuppressed()) {
    return { skipped: true, reason: 'Foreground operation in progress' };
  }
  const body = event.body ?? {};
  const cloudId = body.cloudId ?? extractCloudId(context);

  const evalRes = await runDriftEvaluation({
    cloudId,
    actorId: 'vouch-event-engine',
    actorName: 'Vouch Automated Drift Engine',
    recordLedgerChanges: true,
  });

  if (body.issueKey) {
    const [attestations, bindings, questionnaires, items] = await Promise.all([
      listAttestations(),
      listBindings(),
      listQuestionnaires(),
      listQuestionnaireItems(),
    ]);
    const blast = computeBlastRadius(
      body.issueKey,
      attestations,
      bindings,
      questionnaires,
      items
    );
    const brokenCount = blast.impactedAttestations.filter(
      (a) => a.verdict !== 'VERIFIED'
    ).length;

    if (brokenCount > 0 && blast.totalExposedArrUsd > 0) {
      await addJiraComment(body.issueKey, [
        `[Vouch Customer Promise Alert] Updating ${body.issueKey} invalidated ${brokenCount} customer security attestation(s) affecting ${blast.exposedCustomers.map((c) => c.customer).join(', ')} ($${blast.totalExposedArrUsd.toLocaleString()} ARR exposed).`,
        `Open Apps -> Vouch Trust Desk to inspect the clause diff or spawn a re-attestation task.`,
      ]);
      await addJiraLabel(body.issueKey, 'vouch-promise-drifted');
    }
  }

  return evalRes;
}

export async function lifecycleHandler() {
  try {
    await ensureSchema();
    const meta = await getSiteMeta();
    await saveSiteMeta(meta);
  } catch (err) {
    console.error('Vouch lifecycle ensureSchema note:', err);
  }
}

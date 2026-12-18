import {
  addJiraComment,
  createJiraIssue,
  getCurrentUser,
  getDefaultIssueTypeName,
} from '../atlassian/jiraClient';
import {
  appendAuditLedger,
  getSiteMeta,
  insertQuestionnaire,
  insertQuestionnaireItem,
  listAttestations,
  listAuditLedger,
  listBindings,
  listPolicySpecs,
  listQuestionnaireItems,
  listQuestionnaires,
  saveSiteMeta,
  suppressWebhooks,
  upsertAttestation,
  upsertBinding,
} from '../db/repository';
import { computeBlastRadius, computeExposureSummary } from '../engine/exposure';
import { matchSecurityQuestions } from '../engine/matcher';
import { computeClauseDiff, normalizeClauseText, sha256Hex } from '../engine/sectionDiff';
import { runDriftEvaluation } from './driftRunner';

export async function handleFindVerifiedAnswer(input: {
  question: string;
  customer?: string;
}) {
  const [attestations, bindings] = await Promise.all([
    listAttestations(),
    listBindings(),
  ]);

  if (attestations.length === 0) {
    return {
      status: 'NO_DATA',
      message:
        'No Vouch attestations exist on this site yet. Open Apps -> Vouch Trust Desk and click Seed Northwind Cloud Demo.',
      matches: [],
    };
  }

  const matches = matchSecurityQuestions(input.question, attestations, 3);
  if (matches.length === 0) {
    return {
      status: 'NO_MATCH',
      question: input.question,
      message: 'No matching security attestation found.',
      matches: [],
    };
  }

  const top = matches[0];
  const attBindings = bindings.filter((b) => b.attestationId === top.attestation.id);
  const broken = attBindings.filter((b) => b.verdict !== 'VERIFIED');
  const usable = top.attestation.verdict === 'VERIFIED';

  return {
    status: usable ? 'VERIFIED_USABLE' : 'BLOCKED_STALE',
    customerContext: input.customer ?? null,
    attestationId: top.attestation.id,
    verdict: top.attestation.verdict,
    matchScore: top.score,
    canonicalQuestion: top.attestation.canonicalQuestion,
    answerText: usable
      ? top.attestation.answerText
      : '[BLOCKED BY VOUCH: Evidence drifted — do NOT send old answer as verified]',
    frameworkRefs: top.attestation.frameworkRefs,
    lastVerifiedAt: new Date(top.attestation.attestedAt).toISOString(),
    owner: `${top.attestation.ownerDisplayName} (${top.attestation.ownerTeamName})`,
    evidenceCitations: attBindings.map((b) => ({
      kind: b.kind,
      targetRef: b.targetRef,
      targetLabel: b.targetLabel,
      verdict: b.verdict,
      detail: b.detailMessage,
    })),
    blockReason: usable
      ? null
      : broken.map((b) => b.detailMessage).join(' | ') ||
        `Attestation is ${top.attestation.verdict}.`,
    alternatives: matches.slice(1).map((m) => ({
      attestationId: m.attestation.id,
      canonicalQuestion: m.attestation.canonicalQuestion,
      verdict: m.attestation.verdict,
      matchScore: m.score,
    })),
  };
}

export async function handleInspectExposureAndImpact(input: { targetRef: string }) {
  const [attestations, bindings, questionnaires, items, ledger] = await Promise.all([
    listAttestations(),
    listBindings(),
    listQuestionnaires(),
    listQuestionnaireItems(),
    listAuditLedger(),
  ]);

  const target = (input.targetRef || 'ALL').trim();

  if (target.toUpperCase() === 'ALL') {
    const exposure = computeExposureSummary(
      attestations,
      bindings,
      questionnaires,
      items,
      ledger
    );
    const driftedClaims = attestations
      .filter((a) => a.verdict !== 'VERIFIED')
      .map((a) => {
        const bList = bindings.filter((b) => b.attestationId === a.id && b.verdict !== 'VERIFIED');
        const specBinding = bList.find((b) => b.kind === 'SPEC_SECTION');
        const clauseDiff = specBinding
          ? computeClauseDiff(specBinding.pinnedText, specBinding.observedText)
          : null;
        return {
          attestationId: a.id,
          domain: a.domain,
          canonicalQuestion: a.canonicalQuestion,
          verdict: a.verdict,
          owner: a.ownerDisplayName,
          reasons: bList.map((b) => b.detailMessage),
          clauseDiff,
        };
      });

    return {
      mode: 'EXPOSURE_SUMMARY',
      totalExposedCustomers: exposure.totalExposedCustomers,
      totalExposedArrUsd: exposure.totalExposedArrUsd,
      exposedCustomers: exposure.customers,
      driftedClaims,
    };
  }

  const blast = computeBlastRadius(
    target,
    attestations,
    bindings,
    questionnaires,
    items
  );

  return {
    mode: 'BLAST_RADIUS',
    ...blast,
    warning:
      blast.impactedAttestations.length > 0
        ? `Modifying ${target} impacts ${blast.impactedAttestations.length} customer attestation(s) across ${blast.exposedCustomers.length} customer(s) ($${blast.totalExposedArrUsd.toLocaleString()} ARR).`
        : `No Vouch customer attestations are currently bound to ${target}.`,
  };
}

export async function handleRecordQuestionnaireResponse(input: {
  customer: string;
  arrUsd: number;
  attestationIds: string;
  dealIssueKey?: string;
  channel?: 'UI' | 'ROVO' | 'MCP';
}) {
  const ids = input.attestationIds
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (ids.length === 0) {
    return { ok: false, error: 'No attestationIds provided.' };
  }

  const [user, attestations] = await Promise.all([
    getCurrentUser(),
    listAttestations(),
  ]);
  const attMap = new Map(attestations.map((a) => [a.id, a]));

  const missing: string[] = [];
  const stale: Array<{ id: string; verdict: string; question: string }> = [];

  for (const id of ids) {
    const att = attMap.get(id);
    if (!att) {
      missing.push(id);
    } else if (att.verdict !== 'VERIFIED') {
      stale.push({
        id: att.id,
        verdict: att.verdict,
        question: att.canonicalQuestion,
      });
    }
  }

  if (missing.length > 0 || stale.length > 0) {
    return {
      ok: false,
      rejected: true,
      error:
        'Vouch blocked recording this questionnaire response because one or more attestations are NOT VERIFIED.',
      missingIds: missing,
      blockedStaleItems: stale,
    };
  }

  const now = Date.now();
  const qId = `q-${now}`;
  await insertQuestionnaire({
    id: qId,
    customer: input.customer,
    dealIssueKey: input.dealIssueKey ?? null,
    arrUsd: Number(input.arrUsd) || 0,
    sentAt: now,
    sentBy: user.accountId,
    channel: input.channel ?? 'MCP',
  });

  for (const id of ids) {
    const att = attMap.get(id)!;
    await insertQuestionnaireItem({
      id: `qi-${qId}-${id}`,
      questionnaireId: qId,
      rawQuestion: att.canonicalQuestion,
      attestationId: id,
      matchScore: 1.0,
      answerHash: att.fingerprint,
      verdictAtSend: 'VERIFIED',
    });
  }

  await appendAuditLedger({
    attestationId: ids[0],
    eventType: 'QUESTIONNAIRE_RECORDED',
    actorId: user.accountId,
    actorName: user.displayName,
    payload: {
      questionnaireId: qId,
      customer: input.customer,
      arrUsd: Number(input.arrUsd) || 0,
      attestationIds: ids,
      channel: input.channel ?? 'MCP',
    },
    createdAt: now,
  });

  if (input.dealIssueKey) {
    await addJiraComment(input.dealIssueKey, [
      `Vouch Trust Guard recorded ${ids.length} verified security attestation(s) sent to ${input.customer} ($${Number(input.arrUsd).toLocaleString()} ARR) via ${input.channel ?? 'MCP'}.`,
      `Attestation IDs: ${ids.join(', ')}`,
    ]);
  }

  return {
    ok: true,
    questionnaireId: qId,
    customer: input.customer,
    arrUsd: Number(input.arrUsd) || 0,
    recordedCount: ids.length,
  };
}

export async function handleRequestOrApplyReattestation(input: {
  cloudId: string;
  attestationId: string;
  mode: string;
  reason?: string;
  newAnswerText?: string;
}) {
  const [user, meta, attestations, bindings, specs] = await Promise.all([
    getCurrentUser(),
    getSiteMeta(),
    listAttestations(),
    listBindings(),
    listPolicySpecs(),
  ]);

  const att = attestations.find((a) => a.id === input.attestationId);
  if (!att) {
    return { ok: false, error: `Attestation ${input.attestationId} not found.` };
  }

  const modeUpper = (input.mode || 'REQUEST_TASK').toUpperCase();
  const now = Date.now();

  if (modeUpper === 'REQUEST_TASK') {
    await suppressWebhooks(8000);
    const projectKey = meta.selectedProjectKey;
    let createdTaskKey: string | null = null;
    if (projectKey) {
      const issueType = await getDefaultIssueTypeName(projectKey);
      const attBindings = bindings.filter(
        (b) => b.attestationId === att.id && b.verdict !== 'VERIFIED'
      );
      const res = await createJiraIssue({
        projectKey,
        issueTypeName: issueType,
        summary: `[Vouch Re-Attest] ${att.domain}: ${att.canonicalQuestion}`,
        descriptionParagraphs: [
          `Attestation ID: ${att.id} (Current verdict: ${att.verdict})`,
          `Reason: ${input.reason || attBindings.map((b) => b.detailMessage).join(' | ') || 'Evidence drift detected.'}`,
          `Previous customer-facing answer: ${att.answerText}`,
          `Action required: Review live policy/engineering state and re-pin attestation in Vouch Trust Desk.`,
        ],
        labels: ['vouch-reattestation', 'vouch-demo-seed'],
        assigneeAccountId: att.ownerAccountId || user.accountId,
      });
      createdTaskKey = res.key;
      if (createdTaskKey && !meta.seededIssueKeys.includes(createdTaskKey)) {
        await saveSiteMeta({
          ...meta,
          seededIssueKeys: [...meta.seededIssueKeys, createdTaskKey],
        });
      }
    }

    await appendAuditLedger({
      attestationId: att.id,
      eventType: 'REATTESTATION_REQUESTED',
      actorId: user.accountId,
      actorName: user.displayName,
      payload: {
        createdTaskKey,
        reason: input.reason ?? 'Drift detected',
      },
      createdAt: now,
    });

    return {
      ok: true,
      mode: 'REQUEST_TASK',
      attestationId: att.id,
      createdTaskKey,
      assignedOwner: att.ownerDisplayName,
    };
  }

  if (modeUpper === 'REPIN') {
    await suppressWebhooks(8000);
    const nextAnswer = input.newAnswerText?.trim() || att.answerText;
    const attBindings = bindings.filter((b) => b.attestationId === att.id);

    for (const b of attBindings) {
      if (b.kind === 'SPEC_SECTION') {
        const [specId, slug] = b.targetRef.split('#');
        const spec = specs.find((s) => s.specId === specId);
        const liveSec = spec?.sections.find((s) => s.slug === slug);
        const liveText = liveSec?.rawText || b.observedText || b.pinnedText;
        const liveHash = sha256Hex(normalizeClauseText(liveText));
        await upsertBinding({
          ...b,
          expectedJson: JSON.stringify({
            specId,
            sectionSlug: slug,
            pinnedSha256: liveHash,
          }),
          observedJson: JSON.stringify({ liveSha256: liveHash, sectionFound: true }),
          pinnedText: liveText,
          observedText: liveText,
          verdict: 'VERIFIED',
          detailMessage: `Re-pinned to current clause (${liveHash.slice(0, 8)}).`,
          lastChecked: now,
        });
      } else if (b.kind === 'JIRA_STATE') {
        const obs = (() => {
          try {
            return JSON.parse(b.observedJson) as {
              statusCategory?: string;
              statusName?: string;
            };
          } catch {
            return {};
          }
        })();
        const targetCat = obs.statusCategory || 'Done';
        await upsertBinding({
          ...b,
          expectedJson: JSON.stringify({ expectedStatusCategory: targetCat }),
          pinnedText: obs.statusName || targetCat,
          verdict: 'VERIFIED',
          detailMessage: `Re-pinned Jira baseline (${obs.statusName || targetCat}).`,
          lastChecked: now,
        });
      } else {
        await upsertBinding({
          ...b,
          verdict: 'VERIFIED',
          detailMessage: 'Re-pinned after review.',
          lastChecked: now,
        });
      }
    }

    await upsertAttestation({
      ...att,
      answerText: nextAnswer,
      attestedAt: now,
      attestedBy: user.accountId,
      fingerprint: sha256Hex(nextAnswer),
      verdict: 'VERIFIED',
    });

    await appendAuditLedger({
      attestationId: att.id,
      eventType: 'REPINNED_VERIFIED',
      actorId: user.accountId,
      actorName: user.displayName,
      payload: {
        reason: input.reason ?? 'Owner re-attested after evidence review',
        updatedAnswer: nextAnswer !== att.answerText,
      },
      createdAt: now,
    });

    const evalRes = await runDriftEvaluation({
      cloudId: input.cloudId,
      actorId: user.accountId,
      actorName: user.displayName,
      recordLedgerChanges: true,
    });

    return {
      ok: true,
      mode: 'REPIN',
      attestationId: att.id,
      verdict: 'VERIFIED',
      exposedArrUsd: evalRes.exposedArrUsd,
    };
  }

  return { ok: false, error: `Unsupported mode: ${input.mode}` };
}

import type {
  Attestation,
  AuditLedgerRow,
  CustomerExposureRow,
  EvidenceBinding,
  ExposureSummary,
  Questionnaire,
  QuestionnaireItem,
} from '../types';

export function computeExposureSummary(
  attestations: Attestation[],
  bindings: EvidenceBinding[],
  questionnaires: Questionnaire[],
  items: QuestionnaireItem[],
  ledgerRows: AuditLedgerRow[]
): ExposureSummary {
  const attMap = new Map(attestations.map((a) => [a.id, a]));
  const qMap = new Map(questionnaires.map((q) => [q.id, q]));

  // Map attestationId -> latest drift/invalidation timestamp from audit ledger
  const latestDriftTs = new Map<string, number>();
  for (const row of ledgerRows) {
    if (
      row.eventType === 'VERDICT_DRIFTED' ||
      row.eventType === 'VERDICT_INVALIDATED' ||
      row.eventType === 'SIMULATE_DRIFT'
    ) {
      const prev = latestDriftTs.get(row.attestationId) ?? 0;
      if (row.createdAt > prev) {
        latestDriftTs.set(row.attestationId, row.createdAt);
      }
    }
  }

  // Map attestationId -> human-readable first broken binding detail
  const brokenReasonByAtt = new Map<string, string>();
  for (const b of bindings) {
    if (b.verdict !== 'VERIFIED' && !brokenReasonByAtt.has(b.attestationId)) {
      brokenReasonByAtt.set(b.attestationId, b.detailMessage);
    }
  }

  const exposedByQuestionnaire = new Map<string, CustomerExposureRow>();

  for (const item of items) {
    if (item.verdictAtSend !== 'VERIFIED') continue;
    const att = attMap.get(item.attestationId);
    if (!att || att.verdict === 'VERIFIED') continue;

    const q = qMap.get(item.questionnaireId);
    if (!q) continue;

    let row = exposedByQuestionnaire.get(q.id);
    if (!row) {
      row = {
        customer: q.customer,
        questionnaireId: q.id,
        dealIssueKey: q.dealIssueKey,
        arrUsd: q.arrUsd,
        sentAt: q.sentAt,
        exposedAttestations: [],
      };
      exposedByQuestionnaire.set(q.id, row);
    }

    if (!row.exposedAttestations.some((e) => e.attestationId === att.id)) {
      row.exposedAttestations.push({
        attestationId: att.id,
        canonicalQuestion: att.canonicalQuestion,
        domain: att.domain,
        verdict: att.verdict,
        sentAnswerText: att.answerText,
        driftedAt: latestDriftTs.get(att.id) ?? null,
        reason:
          brokenReasonByAtt.get(att.id) ??
          `Attestation is currently ${att.verdict}.`,
      });
    }
  }

  // Deduplicate ARR per customer name in case multiple questionnaires were sent to the same customer
  const seenCustomerArr = new Map<string, number>();
  const customers = Array.from(exposedByQuestionnaire.values()).sort(
    (a, b) => b.arrUsd - a.arrUsd
  );
  for (const c of customers) {
    const prev = seenCustomerArr.get(c.customer) ?? 0;
    if (c.arrUsd > prev) seenCustomerArr.set(c.customer, c.arrUsd);
  }

  let totalExposedArrUsd = 0;
  for (const arr of seenCustomerArr.values()) {
    totalExposedArrUsd += arr;
  }

  return {
    totalExposedCustomers: seenCustomerArr.size,
    totalExposedArrUsd,
    customers,
  };
}

export interface BlastRadiusResult {
  targetRef: string;
  impactedAttestations: Array<{
    attestationId: string;
    domain: string;
    canonicalQuestion: string;
    verdict: string;
    bindingKind: string;
    directOrTransitive: 'DIRECT' | 'TRANSITIVE';
    brokenReasons: string[];
  }>;
  exposedCustomers: Array<{
    customer: string;
    arrUsd: number;
    sentAt: number;
  }>;
  totalExposedArrUsd: number;
}

/**
 * Answers: "If I reopen/edit Jira issue X or Confluence spec Y, which customer promises break?"
 */
export function computeBlastRadius(
  targetRef: string,
  attestations: Attestation[],
  bindings: EvidenceBinding[],
  questionnaires: Questionnaire[],
  items: QuestionnaireItem[]
): BlastRadiusResult {
  const normalizedRef = targetRef.trim().toLowerCase();
  const attMap = new Map(attestations.map((a) => [a.id, a]));

  const directIds = new Set<string>();
  const kindByAtt = new Map<string, string>();

  for (const b of bindings) {
    const refLower = b.targetRef.toLowerCase();
    const labelLower = b.targetLabel.toLowerCase();
    if (
      refLower === normalizedRef ||
      refLower.startsWith(`${normalizedRef}#`) ||
      refLower.includes(normalizedRef) ||
      labelLower.includes(normalizedRef)
    ) {
      directIds.add(b.attestationId);
      kindByAtt.set(b.attestationId, b.kind);
    }
  }

  // Reverse dependency BFS: find attestations whose dependsOn includes an impacted attestation
  const dependents = new Map<string, string[]>();
  for (const att of attestations) {
    for (const depId of att.dependsOn) {
      const list = dependents.get(depId) ?? [];
      list.push(att.id);
      dependents.set(depId, list);
    }
  }

  const allImpactedIds = new Set<string>(directIds);
  const queue = Array.from(directIds);
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const downstream of dependents.get(curr) ?? []) {
      if (!allImpactedIds.has(downstream)) {
        allImpactedIds.add(downstream);
        queue.push(downstream);
      }
    }
  }

  const impactedAttestations = Array.from(allImpactedIds)
    .map((id) => {
      const att = attMap.get(id);
      if (!att) return null;
      const brokenReasons = bindings
        .filter((b) => b.attestationId === att.id && b.verdict !== 'VERIFIED')
        .map((b) => b.detailMessage);
      return {
        attestationId: att.id,
        domain: att.domain,
        canonicalQuestion: att.canonicalQuestion,
        verdict: att.verdict,
        bindingKind: kindByAtt.get(id) ?? 'DEPENDS_ON',
        directOrTransitive: (directIds.has(id) ? 'DIRECT' : 'TRANSITIVE') as
          | 'DIRECT'
          | 'TRANSITIVE',
        brokenReasons,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const qMap = new Map(questionnaires.map((q) => [q.id, q]));
  const customerMap = new Map<string, { customer: string; arrUsd: number; sentAt: number }>();

  for (const item of items) {
    if (!allImpactedIds.has(item.attestationId)) continue;
    const q = qMap.get(item.questionnaireId);
    if (!q) continue;
    const existing = customerMap.get(q.customer);
    if (!existing || q.arrUsd > existing.arrUsd) {
      customerMap.set(q.customer, {
        customer: q.customer,
        arrUsd: q.arrUsd,
        sentAt: q.sentAt,
      });
    }
  }

  const exposedCustomers = Array.from(customerMap.values()).sort(
    (a, b) => b.arrUsd - a.arrUsd
  );
  const totalExposedArrUsd = exposedCustomers.reduce((sum, c) => sum + c.arrUsd, 0);

  return {
    targetRef,
    impactedAttestations,
    exposedCustomers,
    totalExposedArrUsd,
  };
}

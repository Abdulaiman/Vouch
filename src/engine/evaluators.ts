import type { Attestation, EvidenceBinding, Verdict } from '../types';
import { computeClauseDiff, normalizeClauseText, sha256Hex } from './sectionDiff';

const VERDICT_RANK: Record<Verdict, number> = {
  VERIFIED: 0,
  AGING: 1,
  DRIFTED: 2,
  ORPHANED: 3,
  INVALIDATED: 4,
};

export function maxVerdict(a: Verdict, b: Verdict): Verdict {
  return VERDICT_RANK[a] >= VERDICT_RANK[b] ? a : b;
}

export function isUsableVerdict(verdict: Verdict): boolean {
  return verdict === 'VERIFIED';
}

export interface JiraStateExpected {
  expectedStatusCategory: string; // e.g. 'Done'
  expectedStatusName?: string;
  allowChildOpen?: boolean;
}

export interface JiraStateObserved {
  issueKey: string;
  statusName: string;
  statusCategory: string;
  reopenedChildKeys?: string[];
  unavailable?: boolean;
}

export function evaluateJiraState(
  expected: JiraStateExpected,
  observed: JiraStateObserved
): { verdict: Verdict; detailMessage: string } {
  if (observed.unavailable) {
    return {
      verdict: 'INVALIDATED',
      detailMessage: `Linked Jira issue ${observed.issueKey} could not be verified or was deleted.`,
    };
  }

  const expectedCat = expected.expectedStatusCategory.toLowerCase();
  const actualCat = observed.statusCategory.toLowerCase();

  if (actualCat !== expectedCat) {
    return {
      verdict: 'INVALIDATED',
      detailMessage: `Jira issue ${observed.issueKey} moved to "${observed.statusName}" (${observed.statusCategory}); expected ${expected.expectedStatusCategory}.`,
    };
  }

  if (!expected.allowChildOpen && observed.reopenedChildKeys && observed.reopenedChildKeys.length > 0) {
    return {
      verdict: 'DRIFTED',
      detailMessage: `Child work item(s) under ${observed.issueKey} reopened in Teamwork Graph: ${observed.reopenedChildKeys.join(', ')}.`,
    };
  }

  return {
    verdict: 'VERIFIED',
    detailMessage: `${observed.issueKey} is ${observed.statusName} (${observed.statusCategory}).`,
  };
}

export interface JqlTripwireExpected {
  jql: string;
  maxAllowed: number; // usually 0
  severity?: 'DRIFTED' | 'INVALIDATED';
}

export interface JqlTripwireObserved {
  matchCount: number;
  matchedKeys: string[];
}

export function evaluateJqlTripwire(
  expected: JqlTripwireExpected,
  observed: JqlTripwireObserved
): { verdict: Verdict; detailMessage: string } {
  if (observed.matchCount > expected.maxAllowed) {
    const verdict = expected.severity ?? 'INVALIDATED';
    const sampleKeys = observed.matchedKeys.slice(0, 5).join(', ');
    return {
      verdict,
      detailMessage: `Tripwire matched ${observed.matchCount} issue(s) (${sampleKeys}) since last attestation.`,
    };
  }
  return {
    verdict: 'VERIFIED',
    detailMessage: `0 matching tripwire events since last attestation.`,
  };
}

export interface SpecSectionExpected {
  specId: string;
  sectionSlug: string;
  pinnedSha256: string;
}

export interface SpecSectionObserved {
  liveText: string | null;
  sectionFound: boolean;
  sourceLabel: string;
}

export function evaluateSpecSection(
  expected: SpecSectionExpected,
  pinnedText: string,
  observed: SpecSectionObserved
): { verdict: Verdict; detailMessage: string; liveHash: string | null } {
  if (!observed.sectionFound || observed.liveText === null) {
    return {
      verdict: 'INVALIDATED',
      detailMessage: `Pinned policy section "${expected.sectionSlug}" was removed or missing in ${observed.sourceLabel}.`,
      liveHash: null,
    };
  }

  const normalizedLive = normalizeClauseText(observed.liveText);
  const liveHash = sha256Hex(normalizedLive);

  if (liveHash === expected.pinnedSha256) {
    return {
      verdict: 'VERIFIED',
      detailMessage: `Clause hash verified in ${observed.sourceLabel} (${liveHash.slice(0, 8)}).`,
      liveHash,
    };
  }

  const diff = computeClauseDiff(pinnedText, observed.liveText);
  const changePreview =
    diff.removed.length > 0 || diff.added.length > 0
      ? `Removed: "${diff.removed[0] ?? '—'}" → Added: "${diff.added[0] ?? '—'}"`
      : 'Clause text modified after sign-off.';

  return {
    verdict: 'INVALIDATED',
    detailMessage: `Policy clause "${expected.sectionSlug}" changed in ${observed.sourceLabel}. ${changePreview}`,
    liveHash,
  };
}

export interface GoalStatusExpected {
  goalAri: string;
  goalName: string;
}

export interface GoalStatusObserved {
  available: boolean;
  status: string; // 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'UNKNOWN'
}

export function evaluateGoalStatus(
  expected: GoalStatusExpected,
  observed: GoalStatusObserved
): { verdict: Verdict; detailMessage: string } {
  if (!observed.available) {
    return {
      verdict: 'VERIFIED',
      detailMessage: `Goal check skipped (Teamwork Graph Goal unavailable on site).`,
    };
  }

  const upper = observed.status.toUpperCase();
  if (upper === 'OFF_TRACK' || upper === 'AT_RISK') {
    return {
      verdict: 'DRIFTED',
      detailMessage: `Linked Atlassian Goal "${expected.goalName}" is ${upper}.`,
    };
  }

  return {
    verdict: 'VERIFIED',
    detailMessage: `Linked Atlassian Goal "${expected.goalName}" is ${upper}.`,
  };
}

/**
 * Computes base verdict for each attestation (bindings + TTL + owner active status)
 * and propagates worst verdict along DEPENDS_ON edges with cycle protection.
 */
export function propagateVerdicts(
  attestations: Attestation[],
  bindings: EvidenceBinding[],
  nowMs: number,
  orphanedAttestationIds: Set<string> = new Set()
): Map<string, { verdict: Verdict; reasons: string[] }> {
  const byAttestation = new Map<string, EvidenceBinding[]>();
  for (const b of bindings) {
    const list = byAttestation.get(b.attestationId) ?? [];
    list.push(b);
    byAttestation.set(b.attestationId, list);
  }

  const baseVerdict = new Map<string, Verdict>();
  const reasonsMap = new Map<string, string[]>();

  for (const att of attestations) {
    let v: Verdict = 'VERIFIED';
    const reasons: string[] = [];

    const attBindings = byAttestation.get(att.id) ?? [];
    for (const b of attBindings) {
      if (b.verdict !== 'VERIFIED') {
        v = maxVerdict(v, b.verdict);
        reasons.push(b.detailMessage);
      }
    }

    const msPerDay = 86_400_000;
    const expiresAt = att.attestedAt + att.ttlDays * msPerDay;
    const daysRemaining = Math.ceil((expiresAt - nowMs) / msPerDay);
    if (daysRemaining <= 0) {
      v = maxVerdict(v, 'DRIFTED');
      reasons.push(`Attestation TTL expired (${Math.abs(daysRemaining)}d overdue).`);
    } else if (daysRemaining <= 14) {
      v = maxVerdict(v, 'AGING');
      reasons.push(`Attestation expires in ${daysRemaining} day(s).`);
    }

    if (orphanedAttestationIds.has(att.id)) {
      v = maxVerdict(v, 'ORPHANED');
      reasons.push(`Control owner (${att.ownerDisplayName}) is inactive or detached from owning team.`);
    }

    baseVerdict.set(att.id, v);
    reasonsMap.set(att.id, reasons);
  }

  const attMap = new Map(attestations.map((a) => [a.id, a]));
  const currentVerdict = new Map<string, Verdict>();
  const currentReasons = new Map<string, string[]>();

  for (const att of attestations) {
    currentVerdict.set(att.id, baseVerdict.get(att.id) ?? 'VERIFIED');
    currentReasons.set(att.id, [...(reasonsMap.get(att.id) ?? [])]);
  }

  // Fixed-point iterative relaxation safely propagates worst verdicts across cycles
  for (let pass = 0; pass < attestations.length; pass++) {
    let changed = false;
    for (const att of attestations) {
      let v = currentVerdict.get(att.id) ?? 'VERIFIED';
      const reasons = currentReasons.get(att.id) ?? [];

      for (const depId of att.dependsOn) {
        if (depId === att.id) continue;
        const depVerdict = currentVerdict.get(depId);
        if (!depVerdict || depVerdict === 'VERIFIED') continue;

        const nextV = maxVerdict(v, depVerdict);
        if (nextV !== v) {
          v = nextV;
          currentVerdict.set(att.id, v);
          changed = true;
        }
        const depAtt = attMap.get(depId);
        const msg = `Upstream dependency ${depAtt ? `"${depAtt.canonicalQuestion}"` : depId} is ${depVerdict}.`;
        if (!reasons.includes(msg)) {
          reasons.push(msg);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const finalMap = new Map<string, { verdict: Verdict; reasons: string[] }>();
  for (const att of attestations) {
    finalMap.set(att.id, {
      verdict: currentVerdict.get(att.id) ?? 'VERIFIED',
      reasons: currentReasons.get(att.id) ?? [],
    });
  }

  return finalMap;
}

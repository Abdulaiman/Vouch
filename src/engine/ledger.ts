import type { AuditLedgerRow } from '../types';
import { sha256Hex } from './sectionDiff';

export const GENESIS_HASH = '0'.repeat(64);

export function computeLedgerEntryHash(
  prevHash: string,
  attestationId: string,
  eventType: string,
  actorId: string,
  payloadJson: string,
  createdAt: number
): string {
  const canonical = `${prevHash}|${attestationId}|${eventType}|${actorId}|${payloadJson}|${createdAt}`;
  return sha256Hex(canonical);
}

export function buildLedgerRow(params: {
  prevHash: string;
  attestationId: string;
  eventType: string;
  actorId: string;
  actorName: string;
  payload: Record<string, unknown>;
  createdAt: number;
}): AuditLedgerRow {
  const payloadJson = JSON.stringify(params.payload);
  const entryHash = computeLedgerEntryHash(
    params.prevHash,
    params.attestationId,
    params.eventType,
    params.actorId,
    payloadJson,
    params.createdAt
  );
  return {
    attestationId: params.attestationId,
    eventType: params.eventType,
    actorId: params.actorId,
    actorName: params.actorName,
    payloadJson,
    prevHash: params.prevHash,
    entryHash,
    createdAt: params.createdAt,
  };
}

export function verifyHashChain(rows: AuditLedgerRow[]): {
  valid: boolean;
  checkedCount: number;
  brokenSeq?: number;
  reason?: string;
} {
  if (rows.length === 0) {
    return { valid: true, checkedCount: 0 };
  }

  const ordered = [...rows].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  let expectedPrev = GENESIS_HASH;

  for (let i = 0; i < ordered.length; i++) {
    const r = ordered[i];
    if (r.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenSeq: r.seq ?? i + 1,
        reason: `prevHash mismatch at seq ${r.seq ?? i + 1}`,
      };
    }

    const recomputed = computeLedgerEntryHash(
      r.prevHash,
      r.attestationId,
      r.eventType,
      r.actorId,
      r.payloadJson,
      r.createdAt
    );

    if (recomputed !== r.entryHash) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenSeq: r.seq ?? i + 1,
        reason: `entryHash mismatch at seq ${r.seq ?? i + 1}`,
      };
    }

    expectedPrev = r.entryHash;
  }

  return { valid: true, checkedCount: ordered.length };
}

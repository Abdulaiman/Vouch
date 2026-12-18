import { describe, expect, it, vi } from 'vitest';
import type { Attestation, EvidenceBinding } from '../src/types';

const mockAttestations: Attestation[] = [
  {
    id: 'att-kms-rotation',
    domain: 'Encryption',
    canonicalQuestion: 'How frequently are KMS encryption keys rotated?',
    answerText: 'Customer KMS master keys rotate every 90 days.',
    frameworkRefs: 'SOC 2 CC6.1',
    ownerAccountId: 'u1',
    ownerDisplayName: 'Maya Lin',
    ownerTeamName: 'Platform Security',
    ttlDays: 180,
    verdict: 'INVALIDATED',
    attestedAt: 1700000000000,
    attestedBy: 'u1',
    fingerprint: 'h1',
    dependsOn: [],
  },
  {
    id: 'att-mfa-sso',
    domain: 'Access',
    canonicalQuestion: 'Do you enforce multi-factor authentication (MFA) for production?',
    answerText: 'Yes, hardware FIDO2/TOTP MFA is mandatory for 100% of production access.',
    frameworkRefs: 'SOC 2 CC6.2',
    ownerAccountId: 'u2',
    ownerDisplayName: 'Sam Patel',
    ownerTeamName: 'Identity',
    ttlDays: 180,
    verdict: 'VERIFIED',
    attestedAt: 1700000000000,
    attestedBy: 'u2',
    fingerprint: 'h2',
    dependsOn: [],
  },
];

const mockBindings: EvidenceBinding[] = [
  {
    id: 'b1',
    attestationId: 'att-kms-rotation',
    kind: 'SPEC_SECTION',
    targetRef: 'spec-encryption#kms-key-rotation',
    targetLabel: 'Encryption Standard § KMS Key Rotation',
    expectedJson: '{}',
    observedJson: '{}',
    pinnedText: '90 days',
    observedText: '365 days',
    verdict: 'INVALIDATED',
    detailMessage: 'KMS rotation changed from 90 days to 365 days.',
    lastChecked: 1700000000000,
  },
];

vi.mock('../src/db/repository.js', () => ({
  listAttestations: async () => mockAttestations,
  listBindings: async () => mockBindings,
  listPolicySpecs: async () => [],
  listQuestionnaires: async () => [],
  listQuestionnaireItems: async () => [],
  listAuditLedger: async () => [],
  getSiteMeta: async () => ({
    schemaVersion: 1,
    hasConfluence: false,
    hasTwg: false,
    graphSourceMode: 'REST_FALLBACK',
    selectedProjectKey: 'SEC',
    selectedSpaceKey: null,
    seededIssueKeys: [],
    seededPageIds: [],
    seededSpecIds: [],
    lastEvalAt: null,
  }),
  insertQuestionnaire: vi.fn(async () => undefined),
  insertQuestionnaireItem: vi.fn(async () => undefined),
  appendAuditLedger: vi.fn(async () => undefined),
  saveSiteMeta: vi.fn(async () => undefined),
  suppressWebhooks: vi.fn(async () => undefined),
}));

vi.mock('../src/atlassian/jiraClient.js', () => ({
  getCurrentUser: async () => ({
    accountId: 'u-se',
    displayName: 'Priya SE',
    active: true,
  }),
  addJiraComment: vi.fn(async () => true),
  createJiraIssue: vi.fn(async () => ({ id: '1', key: 'SEC-99' })),
  getDefaultIssueTypeName: async () => 'Task',
}));

import {
  handleFindVerifiedAnswer,
  handleRecordQuestionnaireResponse,
} from '../src/services/actions';

describe('Vouch MCP / Rovo guarded actions', () => {
  it('blocks stale answers when calling find-verified-answer on a drifted control', async () => {
    const res = await handleFindVerifiedAnswer({
      question: 'How often do you rotate KMS keys?',
      customer: 'Acme Bank',
    });
    expect(res.status).toBe('BLOCKED_STALE');
    expect(res.verdict).toBe('INVALIDATED');
    expect(res.answerText).toContain('BLOCKED BY VOUCH');
    expect(res.blockReason).toContain('365 days');
  });

  it('returns verbatim answer when verified', async () => {
    const res = await handleFindVerifiedAnswer({
      question: 'Is 2FA required for production?',
      customer: 'Acme Bank',
    });
    expect(res.status).toBe('VERIFIED_USABLE');
    expect(res.answerText).toContain('FIDO2/TOTP MFA');
  });

  it('hard-rejects recording a questionnaire containing any drifted attestation', async () => {
    const res = await handleRecordQuestionnaireResponse({
      customer: 'Meridian Bank',
      arrUsd: 620000,
      attestationIds: 'att-mfa-sso,att-kms-rotation',
      channel: 'MCP',
    });
    expect(res.ok).toBe(false);
    expect(res.rejected).toBe(true);
    expect(res.blockedStaleItems).toHaveLength(1);
    expect(res.blockedStaleItems?.[0].id).toBe('att-kms-rotation');
  });

  it('records questionnaire cleanly when all attestations are VERIFIED', async () => {
    const res = await handleRecordQuestionnaireResponse({
      customer: 'Meridian Bank',
      arrUsd: 620000,
      attestationIds: 'att-mfa-sso',
      channel: 'MCP',
    });
    expect(res.ok).toBe(true);
    expect(res.recordedCount).toBe(1);
  });
});

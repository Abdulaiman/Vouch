import { describe, expect, it } from 'vitest';
import {
  computeClauseDiff,
  findSectionBySlugOrHeading,
  normalizeClauseText,
  parseConfluenceSections,
  parseMarkdownSections,
  sha256Hex,
} from '../src/engine/sectionDiff';
import {
  evaluateGoalStatus,
  evaluateJiraState,
  evaluateJqlTripwire,
  evaluateSpecSection,
  propagateVerdicts,
} from '../src/engine/evaluators';
import { computeBlastRadius, computeExposureSummary } from '../src/engine/exposure';
import { matchSecurityQuestions } from '../src/engine/matcher';
import { scanAutoBindSuggestions } from '../src/engine/autoBind';
import { buildLedgerRow, GENESIS_HASH, verifyHashChain } from '../src/engine/ledger';
import type {
  Attestation,
  EvidenceBinding,
  PolicySpec,
  Questionnaire,
  QuestionnaireItem,
} from '../src/types';

describe('sectionDiff & Confluence/Markdown clause normalization', () => {
  it('keeps SHA-256 identical across cosmetic XHTML/whitespace edits', () => {
    const md = `## Encryption at Rest\nAll customer data is encrypted at rest using AES-256-GCM.\nKMS master keys rotate every 90 days automatically.`;
    const mdSecs = parseMarkdownSections(md);
    expect(mdSecs).toHaveLength(1);
    const sec = mdSecs[0];
    expect(sec.slug).toBe('encryption-at-rest');

    const xhtmlCosmetic = `<h2>Encryption at Rest</h2><p>All <strong>customer data</strong> is encrypted at rest using   AES-256-GCM.</p><p>KMS master keys rotate every 90 days automatically.</p>`;
    const confSecs = parseConfluenceSections(xhtmlCosmetic);
    expect(confSecs[0].sha256).toBe(sec.sha256);
  });

  it('detects material clause mutation and produces accurate added/removed lines', () => {
    const pinned = `All customer data is encrypted at rest using AES-256-GCM.\nKMS master keys rotate every 90 days automatically.`;
    const edited = `All customer data is encrypted at rest using AES-256-GCM.\nKMS master keys rotate every 365 days on manual review.`;
    const diff = computeClauseDiff(pinned, edited);
    expect(diff.changed).toBe(true);
    expect(diff.removed).toEqual(['KMS master keys rotate every 90 days automatically.']);
    expect(diff.added).toEqual(['KMS master keys rotate every 365 days on manual review.']);
  });

  it('finds section by heading or slug even when other sections exist', () => {
    const md = `# Policy\n## Scope\nApplies to prod.\n## Key Rotation\nRotate every 90 days.`;
    const secs = parseMarkdownSections(md);
    const found = findSectionBySlugOrHeading(secs, 'key-rotation');
    expect(found?.heading).toBe('Key Rotation');
    expect(normalizeClauseText(found?.rawText ?? '')).toBe('Rotate every 90 days.');
  });
});

describe('binding evaluators & cycle-safe verdict propagation', () => {
  it('evaluates all 4 deterministic binding types accurately', () => {
    expect(
      evaluateJiraState(
        { expectedStatusCategory: 'Done' },
        { issueKey: 'SEC-14', statusName: 'In Progress', statusCategory: 'In Progress' }
      ).verdict
    ).toBe('INVALIDATED');

    expect(
      evaluateJiraState(
        { expectedStatusCategory: 'Done' },
        {
          issueKey: 'SEC-14',
          statusName: 'Done',
          statusCategory: 'Done',
          reopenedChildKeys: ['SEC-19'],
        }
      ).verdict
    ).toBe('DRIFTED');

    expect(
      evaluateJqlTripwire(
        { jql: 'labels = security-incident', maxAllowed: 0 },
        { matchCount: 1, matchedKeys: ['SEC-99'] }
      ).verdict
    ).toBe('INVALIDATED');

    const pinned = 'Keys rotate every 90 days.';
    const pinnedHash = sha256Hex(normalizeClauseText(pinned));
    expect(
      evaluateSpecSection(
        { specId: 'spec-enc', sectionSlug: 'key-rotation', pinnedSha256: pinnedHash },
        pinned,
        { liveText: 'Keys rotate every 365 days.', sectionFound: true, sourceLabel: 'Confluence' }
      ).verdict
    ).toBe('INVALIDATED');

    expect(
      evaluateGoalStatus(
        { goalAri: 'ari:goal:1', goalName: 'SOC 2 Renewal' },
        { available: true, status: 'OFF_TRACK' }
      ).verdict
    ).toBe('DRIFTED');
  });

  it('propagates verdicts across DEPENDS_ON without infinite loops on cycles', () => {
    const now = Date.UTC(2026, 11, 16);
    const atts: Attestation[] = [
      {
        id: 'att-subproc',
        domain: 'Privacy',
        canonicalQuestion: 'Is your subprocessor list current?',
        answerText: 'Yes.',
        frameworkRefs: 'GDPR Art 28',
        ownerAccountId: 'u1',
        ownerDisplayName: 'Alex',
        ownerTeamName: 'Privacy',
        ttlDays: 180,
        verdict: 'VERIFIED',
        attestedAt: now - 10 * 86_400_000,
        attestedBy: 'u1',
        fingerprint: 'f1',
        dependsOn: ['att-dpa'], // Intentional cycle with att-dpa
      },
      {
        id: 'att-dpa',
        domain: 'Privacy',
        canonicalQuestion: 'Do you offer a GDPR DPA?',
        answerText: 'Yes.',
        frameworkRefs: 'GDPR',
        ownerAccountId: 'u1',
        ownerDisplayName: 'Alex',
        ownerTeamName: 'Privacy',
        ttlDays: 180,
        verdict: 'VERIFIED',
        attestedAt: now - 10 * 86_400_000,
        attestedBy: 'u1',
        fingerprint: 'f2',
        dependsOn: ['att-subproc'],
      },
    ];

    const bindings: EvidenceBinding[] = [
      {
        id: 'b1',
        attestationId: 'att-subproc',
        kind: 'JIRA_STATE',
        targetRef: 'SEC-20',
        targetLabel: 'Subprocessor Audit',
        expectedJson: '{}',
        observedJson: '{}',
        pinnedText: '',
        observedText: '',
        verdict: 'INVALIDATED',
        detailMessage: 'SEC-20 reopened',
        lastChecked: now,
      },
    ];

    const result = propagateVerdicts(atts, bindings, now);
    expect(result.get('att-subproc')?.verdict).toBe('INVALIDATED');
    expect(result.get('att-dpa')?.verdict).toBe('INVALIDATED');
  });
});

describe('customer ARR exposure, blast radius, BM25 matcher, auto-bind & ledger', () => {
  const now = Date.UTC(2026, 11, 16);
  const atts: Attestation[] = [
    {
      id: 'att-kms',
      domain: 'Encryption',
      canonicalQuestion: 'How frequently are KMS encryption keys rotated?',
      answerText: 'Customer KMS master keys rotate automatically every 90 days with AES-256-GCM.',
      frameworkRefs: 'SOC 2 CC6.1; ISO A.8.24',
      ownerAccountId: 'u1',
      ownerDisplayName: 'Maya Lin',
      ownerTeamName: 'Platform Security',
      ttlDays: 180,
      verdict: 'INVALIDATED',
      attestedAt: now - 14 * 86_400_000,
      attestedBy: 'u1',
      fingerprint: 'h1',
      dependsOn: [],
    },
    {
      id: 'att-mfa',
      domain: 'Access',
      canonicalQuestion: 'Do you enforce multi-factor authentication for production access?',
      answerText: 'Yes, hardware FIDO2/TOTP MFA is mandatory for all production and SSO logins.',
      frameworkRefs: 'SOC 2 CC6.2',
      ownerAccountId: 'u2',
      ownerDisplayName: 'Sam Patel',
      ownerTeamName: 'Identity',
      ttlDays: 180,
      verdict: 'VERIFIED',
      attestedAt: now - 14 * 86_400_000,
      attestedBy: 'u2',
      fingerprint: 'h2',
      dependsOn: [],
    },
  ];

  const bindings: EvidenceBinding[] = [
    {
      id: 'b-kms-jira',
      attestationId: 'att-kms',
      kind: 'JIRA_STATE',
      targetRef: 'SEC-14',
      targetLabel: 'SEC-14: Rotate KMS Master Keys Every 90 Days',
      expectedJson: '{}',
      observedJson: '{}',
      pinnedText: 'Done',
      observedText: 'In Progress',
      verdict: 'INVALIDATED',
      detailMessage: 'SEC-14 reopened to In Progress',
      lastChecked: now,
    },
  ];

  const questionnaires: Questionnaire[] = [
    {
      id: 'q-acme',
      customer: 'Acme Bank',
      dealIssueKey: 'DEAL-10',
      arrUsd: 480000,
      sentAt: now - 14 * 86_400_000,
      sentBy: 'u3',
      channel: 'MCP',
    },
    {
      id: 'q-globex',
      customer: 'Globex Health',
      dealIssueKey: 'DEAL-11',
      arrUsd: 350000,
      sentAt: now - 9 * 86_400_000,
      sentBy: 'u3',
      channel: 'UI',
    },
  ];

  const items: QuestionnaireItem[] = [
    {
      id: 'qi-1',
      questionnaireId: 'q-acme',
      rawQuestion: 'Key rotation schedule?',
      attestationId: 'att-kms',
      matchScore: 0.94,
      answerHash: 'h1',
      verdictAtSend: 'VERIFIED',
    },
    {
      id: 'qi-2',
      questionnaireId: 'q-globex',
      rawQuestion: 'KMS rotation policy?',
      attestationId: 'att-kms',
      matchScore: 0.92,
      answerHash: 'h1',
      verdictAtSend: 'VERIFIED',
    },
    {
      id: 'qi-3',
      questionnaireId: 'q-globex',
      rawQuestion: 'Is 2FA enforced?',
      attestationId: 'att-mfa',
      matchScore: 0.95,
      answerHash: 'h2',
      verdictAtSend: 'VERIFIED',
    },
  ];

  it('computes customer ARR exposure accurately without counting VERIFIED claims', () => {
    const ledger = [
      buildLedgerRow({
        prevHash: GENESIS_HASH,
        attestationId: 'att-kms',
        eventType: 'VERDICT_INVALIDATED',
        actorId: 'system',
        actorName: 'Vouch Drift Engine',
        payload: { reason: 'SEC-14 reopened' },
        createdAt: now - 60_000,
      }),
    ];
    const exposure = computeExposureSummary(atts, bindings, questionnaires, items, ledger);
    expect(exposure.totalExposedCustomers).toBe(2);
    expect(exposure.totalExposedArrUsd).toBe(830000);
    expect(exposure.customers[0].customer).toBe('Acme Bank');
    expect(exposure.customers[0].exposedAttestations).toHaveLength(1);
  });

  it('computes reverse blast radius for Jira issue SEC-14', () => {
    const blast = computeBlastRadius('SEC-14', atts, bindings, questionnaires, items);
    expect(blast.impactedAttestations).toHaveLength(1);
    expect(blast.totalExposedArrUsd).toBe(830000);
  });

  it('matches paraphrased questions using security synonyms (2FA -> MFA)', () => {
    const matches = matchSecurityQuestions('Do engineers use 2FA for prod?', atts);
    expect(matches[0].attestation.id).toBe('att-mfa');
    expect(matches[0].score).toBeGreaterThan(0.5);
  });

  it('suggests missing bindings via 1-Click Auto-Bind Scanner', () => {
    const specs: PolicySpec[] = [
      {
        specId: 'spec-access',
        title: 'Identity & Access Control Policy',
        domain: 'Access',
        confluencePageId: null,
        confluenceVersion: null,
        contentMarkdown: '## Production MFA Enforcement\nHardware FIDO2/TOTP MFA is mandatory for all production logins.',
        sections: parseMarkdownSections('## Production MFA Enforcement\nHardware FIDO2/TOTP MFA is mandatory for all production logins.'),
        ownerAccountId: 'u2',
        ownerDisplayName: 'Sam Patel',
        updatedAt: now,
      },
    ];
    const suggestions = scanAutoBindSuggestions(
      atts,
      bindings,
      [{ key: 'SEC-15', summary: 'Enforce Hardware MFA and SSO for Production', statusCategory: 'Done', labels: ['mfa'] }],
      specs
    );
    expect(suggestions.some((s) => s.attestationId === 'att-mfa' && s.targetRef === 'SEC-15')).toBe(true);
    expect(suggestions.some((s) => s.attestationId === 'att-mfa' && s.kind === 'SPEC_SECTION')).toBe(true);
  });

  it('verifies intact SHA-256 ledger chains and catches single-field tampering', () => {
    const row1 = buildLedgerRow({
      prevHash: GENESIS_HASH,
      attestationId: 'att-kms',
      eventType: 'ATTESTED',
      actorId: 'u1',
      actorName: 'Maya',
      payload: { ok: true },
      createdAt: now - 1000,
    });
    const row2 = buildLedgerRow({
      prevHash: row1.entryHash,
      attestationId: 'att-kms',
      eventType: 'VERDICT_INVALIDATED',
      actorId: 'sys',
      actorName: 'System',
      payload: { issue: 'SEC-14' },
      createdAt: now,
    });
    expect(verifyHashChain([row1, row2]).valid).toBe(true);

    const tampered = { ...row1, payloadJson: JSON.stringify({ ok: false }) };
    const check = verifyHashChain([tampered, row2]);
    expect(check.valid).toBe(false);
    expect(check.brokenSeq).toBe(1);
  });
});

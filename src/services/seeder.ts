import {
  createConfluencePage,
  deleteConfluencePage,
  getConfluencePage,
  markdownToSimpleConfluenceStorage,
  probeConfluence,
  updateConfluencePage,
} from '../atlassian/confluenceClient';
import {
  addJiraComment,
  createJiraIssue,
  deleteJiraIssue,
  getCurrentUser,
  getDefaultIssueTypeName,
  getJiraIssue,
  listJiraProjects,
  reopenIssue,
  transitionIssueToCategory,
} from '../atlassian/jiraClient';
import {
  appendAuditLedger,
  getSiteMeta,
  insertQuestionnaire,
  insertQuestionnaireItem,
  listAttestations,
  listBindings,
  listPolicySpecs,
  saveSiteMeta,
  suppressWebhooks,
  upsertAttestation,
  upsertBinding,
  upsertPolicySpec,
  wipeAllDatabaseTables,
} from '../db/repository';
import {
  findSectionBySlugOrHeading,
  normalizeClauseText,
  parseMarkdownSections,
  sha256Hex,
} from '../engine/sectionDiff';
import type { Attestation, EvidenceBinding, PolicySpec, SiteMeta } from '../types';
import { runDriftEvaluation } from './driftRunner';

const DEMO_LABEL = 'vouch-demo-seed';

interface SeedIssueDef {
  id: string;
  summary: string;
  desc: string[];
  extraLabels: string[];
}

const SEED_ISSUES: SeedIssueDef[] = [
  {
    id: 'kms',
    summary: 'SEC-KMS: Rotate Customer KMS Master Keys Every 90 Days',
    desc: [
      'Enforces automated 90-day AWS KMS customer-managed key (CMK) rotation across US and EU production clusters.',
      'Linked to Northwind Cloud customer security attestation ATT-KMS-90.',
    ],
    extraLabels: ['crypto-control', 'encryption'],
  },
  {
    id: 'aes',
    summary: 'SEC-ENC: Enforce AES-256-GCM Encryption at Rest & TLS 1.3',
    desc: [
      'All RDS volumes, S3 buckets, and Kafka brokers enforce AES-256-GCM at rest and TLS 1.3 in transit.',
    ],
    extraLabels: ['encryption', 'tls'],
  },
  {
    id: 'mfa',
    summary: 'SEC-IAM: Enforce Hardware FIDO2 MFA & SAML 2.0 SSO for Production',
    desc: [
      'Requires phishing-resistant hardware FIDO2 or TOTP MFA plus SAML 2.0 SSO for every production engineer.',
    ],
    extraLabels: ['mfa', 'sso', 'access'],
  },
  {
    id: 'pentest',
    summary: 'SEC-PT: Complete Annual External Penetration Test FY26',
    desc: [
      'Independent CREST-certified penetration test completed with zero critical or high findings remaining open.',
    ],
    extraLabels: ['pentest', 'soc2'],
  },
  {
    id: 'subproc',
    summary: 'SEC-PRIV: Audit GDPR EU Data Residency & Subprocessor Register',
    desc: [
      'Verifies all EU customer tenant data remains pinned to eu-central-1 and subprocessors match published register.',
    ],
    extraLabels: ['gdpr', 'privacy', 'subprocessor'],
  },
  {
    id: 'bcdr',
    summary: 'SEC-DR: Pass Q4 Multi-Region Failover Drill (RTO < 4h, RPO < 15m)',
    desc: [
      'Validates live failover drill across eu-central-1 and us-east-1 within contractual 4-hour RTO and 15-minute RPO.',
    ],
    extraLabels: ['bcdr', 'disaster-recovery'],
  },
];

const SEED_SPECS_DEF = [
  {
    specId: 'spec-encryption',
    title: 'Northwind Encryption & Key Management Standard',
    domain: 'Encryption',
    markdown: [
      '# Northwind Encryption & Key Management Standard',
      '## Encryption at Rest',
      'All customer tenant databases, object stores, and backups are encrypted at rest using AES-256-GCM.',
      '## KMS Key Rotation',
      'KMS master keys rotate automatically every 90 days across all production regions.',
      '## Encryption in Transit',
      'All external and service-to-service connections enforce TLS 1.3 with forward secrecy.',
    ].join('\n'),
  },
  {
    specId: 'spec-access',
    title: 'Northwind Identity & Access Control Policy',
    domain: 'Access',
    markdown: [
      '# Northwind Identity & Access Control Policy',
      '## Multi-Factor Authentication',
      'Phishing-resistant hardware FIDO2 or TOTP MFA is mandatory for 100% of production, cloud, and VPN access.',
      '## Single Sign-On and Least Privilege',
      'Customer enterprise workspaces support SAML 2.0 and OIDC SSO, and internal access follows quarterly RBAC reviews.',
    ].join('\n'),
  },
  {
    specId: 'spec-ir',
    title: 'Northwind Incident Response & Testing Standard',
    domain: 'Incident Response',
    markdown: [
      '# Northwind Incident Response & Testing Standard',
      '## Breach Notification SLA',
      'Confirmed security incidents affecting customer data are escalated and notified to affected customers within 24 hours.',
      '## Penetration Testing',
      'An independent third-party penetration test is performed at least annually and executive summaries are shared under NDA.',
    ].join('\n'),
  },
  {
    specId: 'spec-privacy',
    title: 'Northwind Privacy, Residency & BCDR Standard',
    domain: 'Privacy',
    markdown: [
      '# Northwind Privacy, Residency & BCDR Standard',
      '## EU Data Residency',
      'EU tenant data is processed and stored exclusively within AWS eu-central-1 (Frankfurt) unless configured otherwise.',
      '## Subprocessor Register',
      'Northwind maintains an audited subprocessor register with 30-day advance customer change notice.',
      '## Disaster Recovery RTO',
      'Automated encrypted backups run hourly with a tested Recovery Time Objective (RTO) under 4 hours and RPO under 15 minutes.',
    ].join('\n'),
  },
];

export async function seedNorthwindDemo(params: {
  cloudId: string;
  projectKey?: string;
  spaceKey?: string;
}): Promise<{
  projectKey: string;
  spaceKey: string | null;
  confluenceSeeded: boolean;
  issuesCreated: string[];
  attestationsCreated: number;
}> {
  // Clean any previous seeded state first
  await resetNorthwindDemo();
  await suppressWebhooks(35000);

  try {
    const [user, projects, confProbe] = await Promise.all([
    getCurrentUser(),
    listJiraProjects(),
    probeConfluence(),
  ]);

  const selectedProject =
    projects.find((p) => p.key === params.projectKey) ?? projects[0];
  if (!selectedProject) {
    throw new Error(
      'No writable Jira project found on this site. Please create one Jira project first.'
    );
  }

  const issueTypeName = await getDefaultIssueTypeName(selectedProject.key);

  // Create 6 Jira issues in 2 bounded batches of 3 to stay comfortably under 25s
  const createdIssueById = new Map<string, { id: string; key: string; summary: string }>();
  for (let i = 0; i < SEED_ISSUES.length; i += 3) {
    const batch = SEED_ISSUES.slice(i, i + 3);
    const createdBatch = await Promise.all(
      batch.map(async (def) => {
        const res = await createJiraIssue({
          projectKey: selectedProject.key,
          issueTypeName,
          summary: def.summary,
          descriptionParagraphs: def.desc,
          labels: [DEMO_LABEL, ...def.extraLabels],
          assigneeAccountId: user.accountId,
        });
        await transitionIssueToCategory(res.key, 'done');
        return { defId: def.id, ...res, summary: def.summary };
      })
    );
    for (const item of createdBatch) {
      createdIssueById.set(item.defId, {
        id: item.id,
        key: item.key,
        summary: item.summary,
      });
    }
  }

  // Create Confluence pages if Confluence is connected & a space exists
  const selectedSpace =
    confProbe.available && confProbe.spaces.length > 0
      ? confProbe.spaces.find((s) => s.key === params.spaceKey) ?? confProbe.spaces[0]
      : null;

  const seededPageIds: string[] = [];
  const specMap = new Map<string, PolicySpec>();
  const now = Date.now();
  const suffix = String(now).slice(-4);

  for (const def of SEED_SPECS_DEF) {
    let pageId: string | null = null;
    let pageVersion: number | null = null;
    if (selectedSpace) {
      const created = await createConfluencePage({
        spaceId: selectedSpace.id,
        title: `${def.title} [${suffix}]`,
        storageHtml: markdownToSimpleConfluenceStorage(def.markdown),
      });
      if (created) {
        pageId = created.id;
        pageVersion = created.versionNumber;
        seededPageIds.push(created.id);
      }
    }

    const spec: PolicySpec = {
      specId: def.specId,
      title: def.title,
      domain: def.domain,
      confluencePageId: pageId,
      confluenceVersion: pageVersion,
      contentMarkdown: def.markdown,
      sections: parseMarkdownSections(def.markdown),
      ownerAccountId: user.accountId,
      ownerDisplayName: user.displayName,
      updatedAt: now,
    };
    specMap.set(spec.specId, spec);
    await upsertPolicySpec(spec);
  }

  const attestedAt = now - 14 * 86_400_000;
  const isoDay = new Date(now).toISOString().slice(0, 10);

  const attDefs: Array<{
    id: string;
    domain: string;
    question: string;
    answer: string;
    frameworks: string;
    team: string;
    ttlDays?: number;
    dependsOn?: string[];
  }> = [
    {
      id: 'att-kms-rotation',
      domain: 'Encryption',
      question: 'How frequently are KMS encryption keys rotated?',
      answer:
        'Customer KMS master keys rotate automatically every 90 days across all production regions using AWS KMS CMKs.',
      frameworks: 'SOC 2 CC6.1; ISO 27001 A.8.24; CAIQ EKM-03',
      team: 'Platform Security',
    },
    {
      id: 'att-aes256',
      domain: 'Encryption',
      question: 'Is customer data encrypted at rest and in transit?',
      answer:
        'Yes. All customer databases, backups, and object storage use AES-256-GCM at rest and TLS 1.3 in transit.',
      frameworks: 'SOC 2 CC6.7; PCI-DSS 3.5; HIPAA 164.312',
      team: 'Platform Security',
    },
    {
      id: 'att-mfa-sso',
      domain: 'Access',
      question: 'Do you enforce multi-factor authentication (MFA) and SSO for production access?',
      answer:
        'Yes. Hardware FIDO2 or TOTP MFA is mandatory for 100% of production access, and enterprise tenants support SAML 2.0/OIDC SSO.',
      frameworks: 'SOC 2 CC6.2; ISO 27001 A.8.5',
      team: 'Identity & Access',
    },
    {
      id: 'att-rbac',
      domain: 'Access',
      question: 'How do you enforce least-privilege access reviews?',
      answer:
        'Production access follows role-based least privilege with audited quarterly access reviews and automated deprovisioning.',
      frameworks: 'SOC 2 CC6.3; ISO 27001 A.5.18',
      team: 'Identity & Access',
    },
    {
      id: 'att-breach-sla',
      domain: 'Incident Response',
      question: 'What is your customer security breach notification SLA?',
      answer:
        'Confirmed security incidents affecting customer data are escalated and notified to customers within 24 hours.',
      frameworks: 'GDPR Art 33; SOC 2 CC7.4; HIPAA',
      team: 'Security Operations',
    },
    {
      id: 'att-pentest',
      domain: 'Incident Response',
      question: 'Do you perform independent annual penetration testing?',
      answer:
        'Yes. An independent CREST-certified penetration test is executed annually, and executive reports are shared under NDA.',
      frameworks: 'SOC 2 CC4.1; ISO 27001 A.8.8',
      team: 'Security Operations',
    },
    {
      id: 'att-eu-residency',
      domain: 'Privacy',
      question: 'Can EU customer data remain pinned within European Union regions?',
      answer:
        'Yes. EU customer tenant data is processed and stored exclusively in AWS eu-central-1 (Frankfurt).',
      frameworks: 'GDPR Ch V; ISO 27701',
      team: 'Privacy Engineering',
    },
    {
      id: 'att-subprocessors',
      domain: 'Privacy',
      question: 'Is your subprocessor register audited with advance change notice?',
      answer:
        'Yes. Our subprocessor register is reviewed continuously with 30-day advance notice before onboarding new subprocessors.',
      frameworks: 'GDPR Art 28; SOC 2 CC9.2',
      team: 'Privacy Engineering',
    },
    {
      id: 'att-gdpr-dpa',
      domain: 'Privacy',
      question: 'Do you provide a GDPR-compliant Data Processing Addendum (DPA)?',
      answer:
        'Yes. Northwind executes Standard Contractual Clauses (SCCs) and our GDPR DPA tied to our audited subprocessor register.',
      frameworks: 'GDPR Art 28; SCC 2021',
      team: 'Legal & Privacy',
      dependsOn: ['att-subprocessors'],
    },
    {
      id: 'att-dr-rto',
      domain: 'Resilience',
      question: 'What are your tested Recovery Time Objective (RTO) and RPO?',
      answer:
        'Automated hourly backups and multi-region failover drills verify an RTO under 4 hours and RPO under 15 minutes.',
      frameworks: 'SOC 2 A1.2; ISO 22301',
      team: 'Cloud Reliability',
    },
  ];

  const attestations: Attestation[] = [];
  for (const def of attDefs) {
    const att: Attestation = {
      id: def.id,
      domain: def.domain,
      canonicalQuestion: def.question,
      answerText: def.answer,
      frameworkRefs: def.frameworks,
      ownerAccountId: user.accountId,
      ownerDisplayName: user.displayName,
      ownerTeamName: def.team,
      ttlDays: def.ttlDays ?? 180,
      verdict: 'VERIFIED',
      attestedAt,
      attestedBy: user.accountId,
      fingerprint: sha256Hex(def.answer),
      dependsOn: def.dependsOn ?? [],
    };
    attestations.push(att);
    await upsertAttestation(att);
  }

  // Helper to build SPEC_SECTION binding
  const makeSpecBinding = (
    id: string,
    attestationId: string,
    specId: string,
    sectionSlug: string
  ): EvidenceBinding => {
    const spec = specMap.get(specId)!;
    const sec = findSectionBySlugOrHeading(spec.sections, sectionSlug)!;
    const pinnedText = sec.rawText;
    const pinnedSha256 = sha256Hex(normalizeClauseText(pinnedText));
    return {
      id,
      attestationId,
      kind: 'SPEC_SECTION',
      targetRef: `${specId}#${sec.slug}`,
      targetLabel: `${spec.title} § ${sec.heading}`,
      expectedJson: JSON.stringify({ specId, sectionSlug: sec.slug, pinnedSha256 }),
      observedJson: JSON.stringify({ liveSha256: pinnedSha256, sectionFound: true }),
      pinnedText,
      observedText: pinnedText,
      verdict: 'VERIFIED',
      detailMessage: `Clause hash verified (${pinnedSha256.slice(0, 8)}).`,
      lastChecked: now,
    };
  };

  const makeJiraBinding = (
    id: string,
    attestationId: string,
    issueDefId: string
  ): EvidenceBinding => {
    const created = createdIssueById.get(issueDefId)!;
    return {
      id,
      attestationId,
      kind: 'JIRA_STATE',
      targetRef: created.key,
      targetLabel: `${created.key}: ${created.summary}`,
      expectedJson: JSON.stringify({ expectedStatusCategory: 'Done' }),
      observedJson: JSON.stringify({ statusName: 'Done', statusCategory: 'Done' }),
      pinnedText: 'Done',
      observedText: 'Done',
      verdict: 'VERIFIED',
      detailMessage: `${created.key} is Done.`,
      lastChecked: now,
    };
  };

  const tripwireJql = `project = "${selectedProject.key}" AND labels = "security-incident" AND created >= "${isoDay}"`;

  const bindings: EvidenceBinding[] = [
    makeJiraBinding('b-kms-jira', 'att-kms-rotation', 'kms'),
    makeSpecBinding('b-kms-spec', 'att-kms-rotation', 'spec-encryption', 'kms-key-rotation'),
    makeJiraBinding('b-aes-jira', 'att-aes256', 'aes'),
    makeSpecBinding('b-aes-rest', 'att-aes256', 'spec-encryption', 'encryption-at-rest'),
    makeSpecBinding('b-aes-transit', 'att-aes256', 'spec-encryption', 'encryption-in-transit'),
    makeJiraBinding('b-mfa-jira', 'att-mfa-sso', 'mfa'),
    makeSpecBinding('b-mfa-spec', 'att-mfa-sso', 'spec-access', 'multi-factor-authentication'),
    makeSpecBinding('b-rbac-spec', 'att-rbac', 'spec-access', 'single-sign-on-and-least-privilege'),
    makeSpecBinding('b-ir-spec', 'att-breach-sla', 'spec-ir', 'breach-notification-sla'),
    {
      id: 'b-ir-tripwire',
      attestationId: 'att-breach-sla',
      kind: 'JQL_TRIPWIRE',
      targetRef: tripwireJql,
      targetLabel: `Incident Tripwire (labels = security-incident)`,
      expectedJson: JSON.stringify({
        jql: tripwireJql,
        maxAllowed: 0,
        severity: 'INVALIDATED',
      }),
      observedJson: JSON.stringify({ matchCount: 0, matchedKeys: [] }),
      pinnedText: '0 open security incidents',
      observedText: '0 match(es)',
      verdict: 'VERIFIED',
      detailMessage: '0 matching tripwire events since last attestation.',
      lastChecked: now,
    },
    makeJiraBinding('b-pt-jira', 'att-pentest', 'pentest'),
    makeSpecBinding('b-pt-spec', 'att-pentest', 'spec-ir', 'penetration-testing'),
    makeSpecBinding('b-eu-spec', 'att-eu-residency', 'spec-privacy', 'eu-data-residency'),
    makeJiraBinding('b-sub-jira', 'att-subprocessors', 'subproc'),
    makeSpecBinding('b-sub-spec', 'att-subprocessors', 'spec-privacy', 'subprocessor-register'),
    makeJiraBinding('b-dr-jira', 'att-dr-rto', 'bcdr'),
    makeSpecBinding('b-dr-spec', 'att-dr-rto', 'spec-privacy', 'disaster-recovery-rto'),
    {
      id: 'b-goal-soc2',
      attestationId: 'att-pentest',
      kind: 'GOAL_STATUS',
      targetRef: 'goal-soc2-fy27',
      targetLabel: 'Atlassian Goal: SOC 2 Type II Renewal FY27',
      expectedJson: JSON.stringify({
        goalAri: 'goal-soc2-fy27',
        goalName: 'SOC 2 Type II Renewal FY27',
      }),
      observedJson: JSON.stringify({ available: false, status: 'ON_TRACK' }),
      pinnedText: 'ON_TRACK',
      observedText: 'ON_TRACK',
      verdict: 'VERIFIED',
      detailMessage: 'Linked Goal ON_TRACK.',
      lastChecked: now,
    },
  ];

  for (const b of bindings) {
    await upsertBinding(b);
  }

  // 3 Historical Customer Questionnaires (all VERIFIED when sent)
  const qDefs = [
    {
      id: 'q-acme-bank',
      customer: 'Acme Bank',
      arrUsd: 480000,
      sentAt: now - 14 * 86_400_000,
      channel: 'MCP' as const,
      attIds: ['att-kms-rotation', 'att-aes256', 'att-mfa-sso', 'att-breach-sla'],
    },
    {
      id: 'q-globex-health',
      customer: 'Globex Health',
      arrUsd: 350000,
      sentAt: now - 9 * 86_400_000,
      channel: 'UI' as const,
      attIds: ['att-kms-rotation', 'att-pentest', 'att-dr-rto'],
    },
    {
      id: 'q-initech-fin',
      customer: 'Initech Financial',
      arrUsd: 210000,
      sentAt: now - 5 * 86_400_000,
      channel: 'ROVO' as const,
      attIds: ['att-gdpr-dpa', 'att-eu-residency', 'att-mfa-sso'],
    },
  ];

  for (const qd of qDefs) {
    await insertQuestionnaire({
      id: qd.id,
      customer: qd.customer,
      dealIssueKey: createdIssueById.get('kms')?.key ?? null,
      arrUsd: qd.arrUsd,
      sentAt: qd.sentAt,
      sentBy: user.accountId,
      channel: qd.channel,
    });
    for (const aid of qd.attIds) {
      const att = attestations.find((a) => a.id === aid)!;
      await insertQuestionnaireItem({
        id: `qi-${qd.id}-${aid}`,
        questionnaireId: qd.id,
        rawQuestion: att.canonicalQuestion,
        attestationId: aid,
        matchScore: 0.96,
        answerHash: att.fingerprint,
        verdictAtSend: 'VERIFIED',
      });
    }
  }

  await appendAuditLedger({
    attestationId: 'PROGRAM',
    eventType: 'DEMO_SEEDED',
    actorId: user.accountId,
    actorName: user.displayName,
    payload: {
      projectKey: selectedProject.key,
      spaceKey: selectedSpace?.key ?? null,
      issues: Array.from(createdIssueById.values()).map((x) => x.key),
      attestationsCount: attestations.length,
    },
    createdAt: now,
  });

  const seededIssueKeys = Array.from(createdIssueById.values()).map((x) => x.key);
  const nextMeta: SiteMeta = {
    schemaVersion: 1,
    hasConfluence: Boolean(selectedSpace),
    hasTwg: false,
    graphSourceMode: 'REST_FALLBACK',
    selectedProjectKey: selectedProject.key,
    selectedSpaceKey: selectedSpace?.key ?? null,
    seededIssueKeys,
    seededPageIds,
    seededSpecIds: SEED_SPECS_DEF.map((s) => s.specId),
    lastEvalAt: now,
  };
    await saveSiteMeta(nextMeta);

    // Allow Jira/Confluence REST transitions to settle, then verify & heal any stragglers
    await new Promise((resolve) => setTimeout(resolve, 600));
    const issueChecks = await Promise.all(
      seededIssueKeys.map(async (key) => ({
        key,
        issue: await getJiraIssue(key),
      }))
    );
    const stragglers = issueChecks.filter(
      (entry) => entry.issue && entry.issue.statusCategory.toLowerCase() !== 'done'
    );
    if (stragglers.length > 0) {
      await Promise.all(
        stragglers.map((entry) => transitionIssueToCategory(entry.key, 'done'))
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    await runDriftEvaluation({
      cloudId: params.cloudId,
      actorId: user.accountId,
      actorName: user.displayName,
      recordLedgerChanges: false,
    });

    return {
      projectKey: selectedProject.key,
      spaceKey: selectedSpace?.key ?? null,
      confluenceSeeded: seededPageIds.length > 0,
      issuesCreated: seededIssueKeys,
      attestationsCreated: attestations.length,
    };
  } finally {
    await suppressWebhooks(5000);
  }
}

export async function simulateEngineeringDrift(params: {
  cloudId: string;
}): Promise<{
  mutatedIssueKey: string | null;
  mutatedSpecId: string;
  exposedArrUsd: number;
  exposedCustomers: number;
}> {
  await suppressWebhooks(25000);
  try {
    const [user, bindings, specs] = await Promise.all([
      getCurrentUser(),
      listBindings(),
      listPolicySpecs(),
    ]);

    const kmsJiraBinding = bindings.find((b) => b.id === 'b-kms-jira');
    let mutatedIssueKey: string | null = null;
    let reopenInfo: { transitioned: boolean; toStatusName: string | null } = {
      transitioned: false,
      toStatusName: null,
    };
    if (kmsJiraBinding) {
      mutatedIssueKey = kmsJiraBinding.targetRef;
      reopenInfo = await reopenIssue(mutatedIssueKey);
    }

    const encSpec = specs.find((s) => s.specId === 'spec-encryption');
    if (encSpec) {
      const mutatedMarkdown = encSpec.contentMarkdown.replace(
        'KMS master keys rotate automatically every 90 days across all production regions.',
        'KMS master keys rotate every 365 days upon manual operations review.'
      );
      const updatedSections = parseMarkdownSections(mutatedMarkdown);

      let nextVer = encSpec.confluenceVersion;
      if (encSpec.confluencePageId) {
        const livePage = await getConfluencePage(encSpec.confluencePageId);
        const resVer = await updateConfluencePage({
          pageId: encSpec.confluencePageId,
          title: livePage?.title ?? encSpec.title,
          storageHtml: markdownToSimpleConfluenceStorage(mutatedMarkdown),
          nextVersion: (livePage?.versionNumber ?? encSpec.confluenceVersion ?? 1) + 1,
        });
        if (resVer) nextVer = resVer;
      }

      await upsertPolicySpec({
        ...encSpec,
        contentMarkdown: mutatedMarkdown,
        sections: updatedSections,
        confluenceVersion: nextVer,
        updatedAt: Date.now(),
      });
    }

    await appendAuditLedger({
      attestationId: 'att-kms-rotation',
      eventType: 'SIMULATE_DRIFT',
      actorId: user.accountId,
      actorName: user.displayName,
      payload: {
        mutatedIssueKey,
        reopenedTo: reopenInfo.toStatusName,
        clause: 'KMS Key Rotation',
        change: '90 days automated -> 365 days manual review',
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 900));
    const evalRes = await runDriftEvaluation({
      cloudId: params.cloudId,
      actorId: user.accountId,
      actorName: user.displayName,
      recordLedgerChanges: true,
    });

    if (mutatedIssueKey) {
      await addJiraComment(mutatedIssueKey, [
        `[Vouch Drift Simulation] ${mutatedIssueKey}${reopenInfo.transitioned ? ` transitioned to "${reopenInfo.toStatusName}"` : ''} and KMS Key Rotation policy clause changed: "every 90 days automatically" → "every 365 days upon manual operations review".`,
        `Customer Impact: ${evalRes.exposedCustomers} signed customer(s) (Acme Bank $480k, Globex Health $350k) totaling $${evalRes.exposedArrUsd.toLocaleString()} ARR now hold an INVALIDATED security promise.`,
      ]);
    }

    return {
      mutatedIssueKey,
      mutatedSpecId: 'spec-encryption',
      exposedArrUsd: evalRes.exposedArrUsd,
      exposedCustomers: evalRes.exposedCustomers,
    };
  } finally {
    await suppressWebhooks(5000);
  }
}

export async function resetNorthwindDemo(): Promise<{
  deletedIssues: number;
  deletedPages: number;
}> {
  await suppressWebhooks(20000);
  try {
    const meta = await getSiteMeta();
    let deletedIssues = 0;
    let deletedPages = 0;

    for (const key of meta.seededIssueKeys) {
      if (await deleteJiraIssue(key)) deletedIssues++;
    }
    for (const pageId of meta.seededPageIds) {
      if (await deleteConfluencePage(pageId)) deletedPages++;
    }

    await wipeAllDatabaseTables();
    await saveSiteMeta({
      ...meta,
      seededIssueKeys: [],
      seededPageIds: [],
      seededSpecIds: [],
      lastEvalAt: null,
    });

    return { deletedIssues, deletedPages };
  } finally {
    await suppressWebhooks(4000);
  }
}

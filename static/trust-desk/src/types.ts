export type Verdict =
  | 'VERIFIED'
  | 'AGING'
  | 'DRIFTED'
  | 'ORPHANED'
  | 'INVALIDATED';

export type BindingKind =
  | 'JIRA_STATE'
  | 'JQL_TRIPWIRE'
  | 'SPEC_SECTION'
  | 'GOAL_STATUS';

export interface SpecSection {
  heading: string;
  slug: string;
  rawText: string;
  normalizedText: string;
  sha256: string;
}

export interface PolicySpec {
  specId: string;
  title: string;
  domain: string;
  confluencePageId: string | null;
  confluenceVersion: number | null;
  contentMarkdown: string;
  sections: SpecSection[];
  ownerAccountId: string;
  ownerDisplayName: string;
  updatedAt: number;
}

export interface Attestation {
  id: string;
  domain: string;
  canonicalQuestion: string;
  answerText: string;
  frameworkRefs: string;
  ownerAccountId: string;
  ownerDisplayName: string;
  ownerTeamName: string;
  ttlDays: number;
  verdict: Verdict;
  attestedAt: number;
  attestedBy: string;
  fingerprint: string;
  dependsOn: string[];
}

export interface EvidenceBinding {
  id: string;
  attestationId: string;
  kind: BindingKind;
  targetRef: string;
  targetLabel: string;
  expectedJson: string;
  observedJson: string;
  pinnedText: string;
  observedText: string;
  verdict: Verdict;
  detailMessage: string;
  lastChecked: number;
}

export interface Questionnaire {
  id: string;
  customer: string;
  dealIssueKey: string | null;
  arrUsd: number;
  sentAt: number;
  sentBy: string;
  channel: 'UI' | 'ROVO' | 'MCP';
}

export interface QuestionnaireItem {
  id: string;
  questionnaireId: string;
  rawQuestion: string;
  attestationId: string;
  matchScore: number;
  answerHash: string;
  verdictAtSend: Verdict;
}

export interface AuditLedgerRow {
  seq?: number;
  attestationId: string;
  eventType: string;
  actorId: string;
  actorName: string;
  payloadJson: string;
  prevHash: string;
  entryHash: string;
  createdAt: number;
}

export interface ExposureSummary {
  totalExposedCustomers: number;
  totalExposedArrUsd: number;
  customers: Array<{
    customer: string;
    questionnaireId: string;
    dealIssueKey: string | null;
    arrUsd: number;
    sentAt: number;
    exposedAttestations: Array<{
      attestationId: string;
      canonicalQuestion: string;
      domain: string;
      verdict: Verdict;
      sentAnswerText: string;
      driftedAt: number | null;
      reason: string;
    }>;
  }>;
}

export interface AutoBindSuggestion {
  id: string;
  attestationId: string;
  attestationQuestion: string;
  kind: BindingKind;
  targetRef: string;
  targetLabel: string;
  confidence: number;
  reason: string;
  alreadyBound: boolean;
}

export interface ProjectOption {
  key: string;
  name: string;
}

export interface SpaceOption {
  id: string;
  key: string;
  name: string;
}

export interface DashboardSnapshot {
  siteBaseUrl: string;
  hasConfluence: boolean;
  hasTwg: boolean;
  graphSourceMode: 'TEAMWORK_GRAPH_LIVE' | 'REST_FALLBACK';
  selectedProjectKey: string | null;
  selectedSpaceKey: string | null;
  projects: ProjectOption[];
  spaces: SpaceOption[];
  specs: PolicySpec[];
  attestations: Attestation[];
  bindings: EvidenceBinding[];
  questionnaires: Questionnaire[];
  questionnaireItems: QuestionnaireItem[];
  exposure: ExposureSummary;
  ledger: AuditLedgerRow[];
  chainCheck: {
    valid: boolean;
    checkedCount: number;
    brokenSeq?: number;
    reason?: string;
  };
  lastEvalAt: number | null;
}

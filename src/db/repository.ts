import { kvs } from '@forge/kvs';
import { sql } from '@forge/sql';
import { buildLedgerRow, GENESIS_HASH } from '../engine/ledger';
import type {
  Attestation,
  AuditLedgerRow,
  EvidenceBinding,
  PolicySpec,
  Questionnaire,
  QuestionnaireItem,
  SiteMeta,
  SpecSection,
  Verdict,
} from '../types';
import { ensureSchema } from './schema';

const SITE_META_KEY = 'vouch:site-meta:v1';
const WEBHOOK_SUPPRESS_KEY = 'vouch:suppress-webhooks-until:v1';

export async function suppressWebhooks(durationMs = 25000): Promise<void> {
  await kvs.set(WEBHOOK_SUPPRESS_KEY, Date.now() + durationMs);
}

export async function areWebhooksSuppressed(): Promise<boolean> {
  const until = await kvs.get<number>(WEBHOOK_SUPPRESS_KEY);
  return Number(until ?? 0) > Date.now();
}

export const DEFAULT_SITE_META: SiteMeta = {
  schemaVersion: 1,
  hasConfluence: false,
  hasTwg: false,
  graphSourceMode: 'REST_FALLBACK',
  selectedProjectKey: null,
  selectedSpaceKey: null,
  seededIssueKeys: [],
  seededPageIds: [],
  seededSpecIds: [],
  lastEvalAt: null,
};

export async function getSiteMeta(): Promise<SiteMeta> {
  const stored = await kvs.get<SiteMeta>(SITE_META_KEY);
  return stored ? { ...DEFAULT_SITE_META, ...stored } : { ...DEFAULT_SITE_META };
}

export async function saveSiteMeta(meta: SiteMeta): Promise<void> {
  await kvs.set(SITE_META_KEY, meta);
}

interface RawPolicySpecRow {
  spec_id: string;
  title: string;
  domain: string;
  confluence_page_id: string | null;
  confluence_version: number | null;
  content_markdown: string;
  sections_json: string;
  owner_account_id: string;
  owner_display_name: string;
  updated_at: number | string;
}

interface RawAttestationRow {
  id: string;
  domain: string;
  canonical_question: string;
  answer_text: string;
  framework_refs: string;
  owner_account_id: string;
  owner_display_name: string;
  owner_team_name: string;
  ttl_days: number | string;
  verdict: Verdict;
  attested_at: number | string;
  attested_by: string;
  fingerprint: string;
  depends_on_json: string;
}

interface RawBindingRow {
  id: string;
  attestation_id: string;
  kind: EvidenceBinding['kind'];
  target_ref: string;
  target_label: string;
  expected_json: string;
  observed_json: string;
  pinned_text: string;
  observed_text: string;
  verdict: Verdict;
  detail_message: string;
  last_checked: number | string;
}

interface RawQuestionnaireRow {
  id: string;
  customer: string;
  deal_issue_key: string | null;
  arr_usd: number | string;
  sent_at: number | string;
  sent_by: string;
  channel: 'UI' | 'ROVO' | 'MCP';
}

interface RawQuestionnaireItemRow {
  id: string;
  questionnaire_id: string;
  raw_question: string;
  attestation_id: string;
  match_score: number | string;
  answer_hash: string;
  verdict_at_send: Verdict;
}

interface RawLedgerRow {
  seq: number | string;
  attestation_id: string;
  event_type: string;
  actor_id: string;
  actor_name: string;
  payload_json: string;
  prev_hash: string;
  entry_hash: string;
  created_at: number | string;
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function listPolicySpecs(): Promise<PolicySpec[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawPolicySpecRow>(
      'SELECT spec_id, title, domain, confluence_page_id, confluence_version, content_markdown, sections_json, owner_account_id, owner_display_name, updated_at FROM policy_spec ORDER BY title ASC'
    )
    .execute();
  return res.rows.map((r) => ({
    specId: r.spec_id,
    title: r.title,
    domain: r.domain,
    confluencePageId: r.confluence_page_id,
    confluenceVersion: r.confluence_version === null ? null : Number(r.confluence_version),
    contentMarkdown: r.content_markdown,
    sections: safeJsonParse<SpecSection[]>(r.sections_json, []),
    ownerAccountId: r.owner_account_id,
    ownerDisplayName: r.owner_display_name,
    updatedAt: Number(r.updated_at),
  }));
}

export async function upsertPolicySpec(spec: PolicySpec): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO policy_spec (spec_id, title, domain, confluence_page_id, confluence_version, content_markdown, sections_json, owner_account_id, owner_display_name, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         title = VALUES(title),
         domain = VALUES(domain),
         confluence_page_id = VALUES(confluence_page_id),
         confluence_version = VALUES(confluence_version),
         content_markdown = VALUES(content_markdown),
         sections_json = VALUES(sections_json),
         owner_account_id = VALUES(owner_account_id),
         owner_display_name = VALUES(owner_display_name),
         updated_at = VALUES(updated_at)`
    )
    .bindParams(
      spec.specId,
      spec.title,
      spec.domain,
      spec.confluencePageId,
      spec.confluenceVersion,
      spec.contentMarkdown,
      JSON.stringify(spec.sections),
      spec.ownerAccountId,
      spec.ownerDisplayName,
      spec.updatedAt
    )
    .execute();
}

export async function listAttestations(): Promise<Attestation[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawAttestationRow>(
      'SELECT id, domain, canonical_question, answer_text, framework_refs, owner_account_id, owner_display_name, owner_team_name, ttl_days, verdict, attested_at, attested_by, fingerprint, depends_on_json FROM attestation ORDER BY domain ASC, id ASC'
    )
    .execute();
  return res.rows.map((r) => ({
    id: r.id,
    domain: r.domain,
    canonicalQuestion: r.canonical_question,
    answerText: r.answer_text,
    frameworkRefs: r.framework_refs,
    ownerAccountId: r.owner_account_id,
    ownerDisplayName: r.owner_display_name,
    ownerTeamName: r.owner_team_name,
    ttlDays: Number(r.ttl_days),
    verdict: r.verdict,
    attestedAt: Number(r.attested_at),
    attestedBy: r.attested_by,
    fingerprint: r.fingerprint,
    dependsOn: safeJsonParse<string[]>(r.depends_on_json, []),
  }));
}

export async function upsertAttestation(att: Attestation): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO attestation (id, domain, canonical_question, answer_text, framework_refs, owner_account_id, owner_display_name, owner_team_name, ttl_days, verdict, attested_at, attested_by, fingerprint, depends_on_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         domain = VALUES(domain),
         canonical_question = VALUES(canonical_question),
         answer_text = VALUES(answer_text),
         framework_refs = VALUES(framework_refs),
         owner_account_id = VALUES(owner_account_id),
         owner_display_name = VALUES(owner_display_name),
         owner_team_name = VALUES(owner_team_name),
         ttl_days = VALUES(ttl_days),
         verdict = VALUES(verdict),
         attested_at = VALUES(attested_at),
         attested_by = VALUES(attested_by),
         fingerprint = VALUES(fingerprint),
         depends_on_json = VALUES(depends_on_json)`
    )
    .bindParams(
      att.id,
      att.domain,
      att.canonicalQuestion,
      att.answerText,
      att.frameworkRefs,
      att.ownerAccountId,
      att.ownerDisplayName,
      att.ownerTeamName,
      att.ttlDays,
      att.verdict,
      att.attestedAt,
      att.attestedBy,
      att.fingerprint,
      JSON.stringify(att.dependsOn)
    )
    .execute();
}

export async function listBindings(): Promise<EvidenceBinding[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawBindingRow>(
      'SELECT id, attestation_id, kind, target_ref, target_label, expected_json, observed_json, pinned_text, observed_text, verdict, detail_message, last_checked FROM evidence_binding ORDER BY attestation_id ASC, id ASC'
    )
    .execute();
  return res.rows.map((r) => ({
    id: r.id,
    attestationId: r.attestation_id,
    kind: r.kind,
    targetRef: r.target_ref,
    targetLabel: r.target_label,
    expectedJson: r.expected_json,
    observedJson: r.observed_json,
    pinnedText: r.pinned_text,
    observedText: r.observed_text,
    verdict: r.verdict,
    detailMessage: r.detail_message,
    lastChecked: Number(r.last_checked),
  }));
}

export async function upsertBinding(b: EvidenceBinding): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO evidence_binding (id, attestation_id, kind, target_ref, target_label, expected_json, observed_json, pinned_text, observed_text, verdict, detail_message, last_checked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         attestation_id = VALUES(attestation_id),
         kind = VALUES(kind),
         target_ref = VALUES(target_ref),
         target_label = VALUES(target_label),
         expected_json = VALUES(expected_json),
         observed_json = VALUES(observed_json),
         pinned_text = VALUES(pinned_text),
         observed_text = VALUES(observed_text),
         verdict = VALUES(verdict),
         detail_message = VALUES(detail_message),
         last_checked = VALUES(last_checked)`
    )
    .bindParams(
      b.id,
      b.attestationId,
      b.kind,
      b.targetRef,
      b.targetLabel,
      b.expectedJson,
      b.observedJson,
      b.pinnedText,
      b.observedText,
      b.verdict,
      b.detailMessage,
      b.lastChecked
    )
    .execute();
}

export async function listQuestionnaires(): Promise<Questionnaire[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawQuestionnaireRow>(
      'SELECT id, customer, deal_issue_key, arr_usd, sent_at, sent_by, channel FROM questionnaire ORDER BY sent_at DESC'
    )
    .execute();
  return res.rows.map((r) => ({
    id: r.id,
    customer: r.customer,
    dealIssueKey: r.deal_issue_key,
    arrUsd: Number(r.arr_usd),
    sentAt: Number(r.sent_at),
    sentBy: r.sent_by,
    channel: r.channel,
  }));
}

export async function insertQuestionnaire(q: Questionnaire): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      'INSERT INTO questionnaire (id, customer, deal_issue_key, arr_usd, sent_at, sent_by, channel) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bindParams(q.id, q.customer, q.dealIssueKey, q.arrUsd, q.sentAt, q.sentBy, q.channel)
    .execute();
}

export async function listQuestionnaireItems(): Promise<QuestionnaireItem[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawQuestionnaireItemRow>(
      'SELECT id, questionnaire_id, raw_question, attestation_id, match_score, answer_hash, verdict_at_send FROM questionnaire_item ORDER BY questionnaire_id ASC, id ASC'
    )
    .execute();
  return res.rows.map((r) => ({
    id: r.id,
    questionnaireId: r.questionnaire_id,
    rawQuestion: r.raw_question,
    attestationId: r.attestation_id,
    matchScore: Number(r.match_score),
    answerHash: r.answer_hash,
    verdictAtSend: r.verdict_at_send,
  }));
}

export async function insertQuestionnaireItem(item: QuestionnaireItem): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      'INSERT INTO questionnaire_item (id, questionnaire_id, raw_question, attestation_id, match_score, answer_hash, verdict_at_send) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bindParams(
      item.id,
      item.questionnaireId,
      item.rawQuestion,
      item.attestationId,
      item.matchScore,
      item.answerHash,
      item.verdictAtSend
    )
    .execute();
}

export async function listAuditLedger(): Promise<AuditLedgerRow[]> {
  await ensureSchema();
  const res = await sql
    .prepare<RawLedgerRow>(
      'SELECT seq, attestation_id, event_type, actor_id, actor_name, payload_json, prev_hash, entry_hash, created_at FROM audit_ledger_v2 ORDER BY seq ASC'
    )
    .execute();
  return res.rows.map((r) => ({
    seq: Number(r.seq),
    attestationId: r.attestation_id,
    eventType: r.event_type,
    actorId: r.actor_id,
    actorName: r.actor_name,
    payloadJson: r.payload_json,
    prevHash: r.prev_hash,
    entryHash: r.entry_hash,
    createdAt: Number(r.created_at),
  }));
}

export async function appendAuditLedger(params: {
  attestationId: string;
  eventType: string;
  actorId: string;
  actorName: string;
  payload: Record<string, unknown>;
  createdAt?: number;
}): Promise<AuditLedgerRow> {
  await ensureSchema();

  for (let attempt = 0; attempt < 5; attempt++) {
    const latest = await sql
      .prepare<{ seq: number | string; entry_hash: string }>(
        'SELECT seq, entry_hash FROM audit_ledger_v2 ORDER BY seq DESC LIMIT 1'
      )
      .execute();

    const nextSeq = latest.rows[0] ? Number(latest.rows[0].seq) + 1 : 1;
    const prevHash = latest.rows[0]?.entry_hash ?? GENESIS_HASH;
    const row = buildLedgerRow({
      prevHash,
      attestationId: params.attestationId,
      eventType: params.eventType,
      actorId: params.actorId,
      actorName: params.actorName,
      payload: params.payload,
      createdAt: params.createdAt ?? Date.now(),
    });

    try {
      await sql
        .prepare(
          'INSERT INTO audit_ledger_v2 (seq, attestation_id, event_type, actor_id, actor_name, payload_json, prev_hash, entry_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bindParams(
          nextSeq,
          row.attestationId,
          row.eventType,
          row.actorId,
          row.actorName,
          row.payloadJson,
          row.prevHash,
          row.entryHash,
          row.createdAt
        )
        .execute();

      return { ...row, seq: nextSeq };
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, 60 + attempt * 40));
    }
  }

  throw new Error('Failed to append audit ledger entry after retries.');
}

export async function wipeAllDatabaseTables(): Promise<void> {
  await ensureSchema();
  await sql.prepare('DELETE FROM audit_ledger_v2').execute();
  await sql.prepare('DELETE FROM audit_ledger').execute();
  await sql.prepare('DELETE FROM questionnaire_item').execute();
  await sql.prepare('DELETE FROM questionnaire').execute();
  await sql.prepare('DELETE FROM evidence_binding').execute();
  await sql.prepare('DELETE FROM attestation').execute();
  await sql.prepare('DELETE FROM policy_spec').execute();
}

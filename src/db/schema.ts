import { migrationRunner } from '@forge/sql';

export const CREATE_POLICY_SPEC_TABLE = `
  CREATE TABLE IF NOT EXISTS policy_spec (
    spec_id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    domain VARCHAR(64) NOT NULL,
    confluence_page_id VARCHAR(64) NULL,
    confluence_version INT NULL,
    content_markdown MEDIUMTEXT NOT NULL,
    sections_json MEDIUMTEXT NOT NULL,
    owner_account_id VARCHAR(128) NOT NULL,
    owner_display_name VARCHAR(160) NOT NULL,
    updated_at BIGINT NOT NULL
  )
`;

export const CREATE_ATTESTATION_TABLE = `
  CREATE TABLE IF NOT EXISTS attestation (
    id VARCHAR(64) PRIMARY KEY,
    domain VARCHAR(64) NOT NULL,
    canonical_question TEXT NOT NULL,
    answer_text TEXT NOT NULL,
    framework_refs VARCHAR(255) NOT NULL,
    owner_account_id VARCHAR(128) NOT NULL,
    owner_display_name VARCHAR(160) NOT NULL,
    owner_team_name VARCHAR(128) NOT NULL,
    ttl_days INT NOT NULL DEFAULT 180,
    verdict VARCHAR(20) NOT NULL,
    attested_at BIGINT NOT NULL,
    attested_by VARCHAR(128) NOT NULL,
    fingerprint CHAR(64) NOT NULL,
    depends_on_json TEXT NOT NULL
  )
`;

export const CREATE_EVIDENCE_BINDING_TABLE = `
  CREATE TABLE IF NOT EXISTS evidence_binding (
    id VARCHAR(80) PRIMARY KEY,
    attestation_id VARCHAR(64) NOT NULL,
    kind VARCHAR(24) NOT NULL,
    target_ref VARCHAR(255) NOT NULL,
    target_label VARCHAR(255) NOT NULL,
    expected_json TEXT NOT NULL,
    observed_json TEXT NOT NULL,
    pinned_text MEDIUMTEXT NOT NULL,
    observed_text MEDIUMTEXT NOT NULL,
    verdict VARCHAR(20) NOT NULL,
    detail_message TEXT NOT NULL,
    last_checked BIGINT NOT NULL,
    INDEX idx_eb_att (attestation_id)
  )
`;

export const CREATE_QUESTIONNAIRE_TABLE = `
  CREATE TABLE IF NOT EXISTS questionnaire (
    id VARCHAR(64) PRIMARY KEY,
    customer VARCHAR(160) NOT NULL,
    deal_issue_key VARCHAR(32) NULL,
    arr_usd INT NOT NULL DEFAULT 0,
    sent_at BIGINT NOT NULL,
    sent_by VARCHAR(128) NOT NULL,
    channel VARCHAR(16) NOT NULL
  )
`;

export const CREATE_QUESTIONNAIRE_ITEM_TABLE = `
  CREATE TABLE IF NOT EXISTS questionnaire_item (
    id VARCHAR(64) PRIMARY KEY,
    questionnaire_id VARCHAR(64) NOT NULL,
    raw_question TEXT NOT NULL,
    attestation_id VARCHAR(64) NOT NULL,
    match_score DOUBLE NOT NULL,
    answer_hash CHAR(64) NOT NULL,
    verdict_at_send VARCHAR(20) NOT NULL,
    INDEX idx_qi_q (questionnaire_id),
    INDEX idx_qi_att (attestation_id)
  )
`;

export const CREATE_AUDIT_LEDGER_TABLE = `
  CREATE TABLE IF NOT EXISTS audit_ledger (
    seq BIGINT AUTO_INCREMENT PRIMARY KEY,
    attestation_id VARCHAR(64) NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    actor_id VARCHAR(128) NOT NULL,
    actor_name VARCHAR(160) NOT NULL,
    payload_json TEXT NOT NULL,
    prev_hash CHAR(64) NOT NULL,
    entry_hash CHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_ledger_att (attestation_id)
  )
`;

export const CREATE_AUDIT_LEDGER_V2_TABLE = `
  CREATE TABLE IF NOT EXISTS audit_ledger_v2 (
    seq INT PRIMARY KEY,
    attestation_id VARCHAR(64) NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    actor_id VARCHAR(128) NOT NULL,
    actor_name VARCHAR(160) NOT NULL,
    payload_json TEXT NOT NULL,
    prev_hash CHAR(64) NOT NULL,
    entry_hash CHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX idx_ledger_v2_att (attestation_id)
  )
`;

let schemaPromise: Promise<void> | null = null;
let schemaReady = false;

export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await migrationRunner
        .enqueue('v001_create_policy_spec', CREATE_POLICY_SPEC_TABLE)
        .enqueue('v002_create_attestation', CREATE_ATTESTATION_TABLE)
        .enqueue('v003_create_evidence_binding', CREATE_EVIDENCE_BINDING_TABLE)
        .enqueue('v004_create_questionnaire', CREATE_QUESTIONNAIRE_TABLE)
        .enqueue('v005_create_questionnaire_item', CREATE_QUESTIONNAIRE_ITEM_TABLE)
        .enqueue('v006_create_audit_ledger', CREATE_AUDIT_LEDGER_TABLE)
        .enqueue('v007_create_audit_ledger_v2', CREATE_AUDIT_LEDGER_V2_TABLE)
        .run();
      schemaReady = true;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

---
name: vouch-trust-verification
description: Verify customer security questionnaire answers and pre-flight security blast radius against live Atlassian evidence using Vouch MCP tools.
---

# Vouch Trust Verification (External MCP Playbook)

Use these Vouch tools exposed through Atlassian MCP (`https://mcp.atlassian.com/v2/mcp`) whenever:
1. You are helping a Solutions Engineer or Sales Engineer answer a customer security questionnaire (`.xlsx`, `.csv`, `.docx`, or email questions).
2. You are a Platform / Security Engineer about to modify security-critical infrastructure, key rotation, authentication, or policy code linked to a Jira issue.

## Workflow A: Answering Customer Security Questionnaires (Solutions Engineering)
1. For each question row in the customer's spreadsheet or document, call `find-verified-answer` with the exact `question` text and `customer` name.
2. Check the returned `status`:
   - If `status === "VERIFIED_USABLE"`, copy `answerText` **verbatim** into the questionnaire response and cite `evidenceCitations` + `lastVerifiedAt`.
   - If `status === "BLOCKED_STALE"` (verdict is `DRIFTED`, `INVALIDATED`, `ORPHANED`, or `AGING`), **DO NOT** fill the answer as verified. Mark the cell as `PENDING INFOSEC RE-ATTESTATION`, state the exact broken Jira issue / Confluence clause from `blockReason`, and offer to call `request-or-apply-reattestation` with `mode: "REQUEST_TASK"`.
3. Once verified answers are finalized, call `record-questionnaire-response` with `customer`, `arrUsd`, and comma-separated `attestationIds` so Vouch tracks future drift against that customer's ARR.

## Workflow B: Pre-Flight Change Impact Check (Engineering in Cursor / VS Code / Claude Code)
1. Before editing code or closing/reopening a security-related Jira issue (e.g., `SEC-14`), call `inspect-exposure-and-impact` with `targetRef` set to the Jira issue key or Confluence page ID.
2. Report every dependent customer attestation, affected customer names, and `$ ARR` at risk before proceeding with the code change.
3. If the change invalidates an active customer promise, prompt the engineer to trigger `request-or-apply-reattestation` (`mode: "REQUEST_TASK"`).

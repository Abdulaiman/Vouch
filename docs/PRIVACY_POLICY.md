# Privacy Policy — Vouch

**Effective Date:** December 18, 2026  
**Vendor / Developer:** Vouch Studio (Rabiu Abdulazeez)  
**Support Contact:** `abduldanmaihaja@gmail.com`

---

## 1. Runs 100% Inside Atlassian ("Runs on Atlassian")

Vouch is built natively on **Atlassian Forge** (`nodejs26.x`) with **zero external servers, zero third-party AI APIs, and zero external network egress**. All application logic, deterministic evaluations, and data storage operate strictly within your organization's Atlassian Cloud tenancy using Atlassian-managed **Forge SQL (`@forge/sql`)** and **Forge KVS (`@forge/kvs`)**.

## 2. Information Vouch Accesses & Stores

To deliver security attestation tracking, ownership attribution, and tamper-evident audit logging, Vouch accesses and persists the following data inside Atlassian-hosted storage:

* **Atlassian Account References:** User `accountId` and display name strings strictly for identifying attestation owners, Teamwork Graph owners, and audit ledger actors (`actor_id`, `actor_name` in `@forge/sql`).
* **Jira & Confluence Content Metadata:** Issue keys, statuses, labels, issue comments posted by Vouch actions, Confluence page IDs, version numbers, policy clause text/hashes, and JQL evaluation results.
* **Questionnaire & Customer Records:** Customer organization names, ARR figures, and matched attestation hashes explicitly entered or seeded by authorized site users.

Vouch does **not** transmit personal data, Jira issues, Confluence pages, or customer questionnaires to any developer-controlled database or third-party analytics service.

## 3. Permissions & Authentication

* Jira and Confluence API calls initiated from UI resolvers, Rovo actions, and Forge MCP (`rovo:mcp`) execute strictly under the authenticated Atlassian user's permissions (`asUser()`) within the least-privilege scopes declared in `manifest.yml`.
* External MCP clients (such as Claude Desktop or Claude Code) must authenticate through Atlassian's OAuth 2.1 flow and require explicit site administrator enablement under **Atlassian Administration → Connected apps → Tools**.

## 4. Data Retention & Deletion

* All seeded demonstration records can be removed at any time using the **Reset Demo** action inside Vouch Trust Desk.
* Uninstalling the Vouch app from your Atlassian site deletes the app's Forge-hosted storage (`@forge/sql` and `@forge/kvs`) according to Atlassian Cloud Forge data-lifecycle policies.
* For privacy questions or deletion requests, contact `abduldanmaihaja@gmail.com`.

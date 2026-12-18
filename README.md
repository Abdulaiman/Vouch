# Vouch — Continuous Security-Promise Drift, ARR Exposure & MCP Verification

**Codegeist 2026 Submission** · **Main Category:** *Apps for Business Teams* · **Bonus Targets:** *Best Agents*, *Best App with Atlassian MCP*, *Best Apps with Teamwork Graph Integration*

> Every security promise your sales team sends customers, bound directly to live Jira issues, Confluence policy clauses, and Atlassian Goals—catching ARR drift the instant engineering changes a control.

---

## Why Vouch Exists

B2B SaaS teams win enterprise contracts by signing security questionnaires (*"Do you rotate KMS master keys every 90 days?"*, *"Is MFA required for admin access?"*). Months later, an engineer reopens a Jira ticket or edits a Confluence standard from `90 days` to `365 days`. Sales never finds out—leaving signed customer ARR silently exposed and putting future deals at risk of stale questionnaire answers.

**Vouch** solves this **100% natively on Atlassian Forge** (`Runs on Atlassian` eligible — **zero external servers, zero external AI APIs, zero external data egress**).

---

## Core Architecture & Features

| Surface / Capability | What It Does |
| :--- | :--- |
| **1. Interactive Ripple Evidence Graph** | 3-column live map connecting **Atlassian Evidence** (Jira tickets, JQL tripwires, Confluence policy sections, Atlassian Goals) → **10 Attested Claims** → **Signed Customers & Exposed ARR**, complete with a side-by-side **Clause Diff (`v1 → v2`)**, **Inline Policy Spec Editor**, 1-click **Re-Attestation Jira Task** creation, and **Re-Pin & Certify**. |
| **2. Questionnaire Workspace & Guardrail** | Built-in deterministic keyword + synonym matcher (`BM25` + domain synonyms) pairs buyer questions against live evidence and **hard-blocks (`HTTP 409`) stale/drifted rows** from being recorded or exported while letting verified rows export cleanly to `.CSV` and Markdown. |
| **3. Auto-Bind Scanner** | Zero-config discovery across live Jira issues and Confluence policy sections, scoring and binding candidate evidence links into Forge SQL without corrupting healthy claims. |
| **4. Tamper-Evident Audit Ledger & MCP** | Contiguous `seq`-indexed SHA-256 hash chain in **Forge SQL (`audit_ledger_v2`)** with 1-click cryptographic integrity verification (`Verify Integrity`), plus external MCP setup instructions. |
| **Jira Issue Panel (`jira:issuePanel`)** | **Vouch Customer Promise Impact** panel embedded inside Jira tickets—warning engineers *before* modifying a ticket how much customer ARR depends on it and posting automatic drift alert comments on regression. |
| **Confluence Byline (`confluence:contentBylineItem`)** | **Vouch Attestations** byline badge on policy pages showing linked security claims and clause integrity status. |
| **Rovo Agent & Skill (`rovo:agent` + `rovo:skill`)** | **`Vouch Trust Analyst`** backed by **`vouch-playbook`** and 4 live `action` tools—strictly translating deterministic compliance truth from Forge SQL into plain-English executive briefings (and spawning Jira remediation tasks from chat). |
| **External Atlassian MCP (`rovo:mcp`)** | Exposes `find-verified-answer`, `inspect-exposure-and-impact`, `record-questionnaire-response`, and `request-or-apply-reattestation` over Atlassian's managed Forge MCP endpoint (`https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea`) for **Claude Desktop**, **Claude Code**, and **Cursor**. |

---

## 60-Second Judge Quickstart

1. Open our Devpost **Production Installation Link** and install onto your test site — **be sure to check the optional `Confluence` checkbox alongside `Jira`** before clicking **Install** so Vouch seeds live versioned Confluence policy pages and clause diffs *(also works on Jira-only sites via inline Forge SQL specs)*.
2. Open **Jira → Apps → Vouch Trust Desk**.
3. Pick any existing project/space (auto-detected) and click **`Seed Northwind Cloud Demo (~7s)`**.
4. Click **`Simulate Engineering Drift`** to see `$830,000 ARR` ripple crimson across *Acme Bank ($480k)* and *Globex Health ($350k)* with a live `90 days → 365 days` Confluence diff and reopened Jira ticket alert.
5. Test **Tab 2 (`Test Guardrail` + `Record & Export VERIFIED Rows Only`)**, **Tab 3 (`Scan Jira Issues & Policy Sections`)**, **Ask Rovo → `Vouch Trust Analyst`**, **Re-Pin & Certify** back to `$0`, and **Tab 4 (`Verify Integrity`)**.
6. Click **`Reset Demo`** at any time to cleanly delete all `vouch-demo-seed` items.

---

## Local Development & Verification

```bash
npm install
npm --prefix static/trust-desk install
npm run build        # Builds React+Vite Custom UI + runs TypeScript check (tsc --noEmit)
npm test             # Runs deterministic Vitest engine & action unit tests
```

---

## Documentation & Policies

* [Privacy Policy](docs/PRIVACY_POLICY.md)
* [Terms of Service](docs/TERMS_OF_SERVICE.md)
* [Codegeist 2026 Submission Checklist](docs/SUBMISSION_CHECKLIST.md)
* [Devpost Submission Copy-Paste Pack](docs/DEVPOST_SUBMISSION.md)
* [Demo Video Script (~4:50)](docs/VIDEO_SCRIPT.md)

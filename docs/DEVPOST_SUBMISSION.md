# Vouch — Codegeist 2026 Devpost Submission Copy-Paste Pack

Use this file to fill out `https://codegeist2026.devpost.com/` cleanly without missing any field.

---

## 1. Basic Form Fields

* **Project Name:** `Vouch`
* **Elevator Pitch / Tagline:**
  > Every security promise your sales team sends customers, bound to live Jira issues, policy clauses, and Atlassian Goals—catching ARR drift the instant engineering changes a control.
* **Main Track / Category:** `Apps for Business Teams`
* **Bonus Prizes Checked:**
  * [x] **Best Agents**
  * [x] **Best App with Atlassian MCP**
  * [x] **Best Apps with Teamwork Graph Integration**
* **Built With Tags:**
  `atlassian-forge`, `rovo`, `atlassian-mcp`, `teamwork-graph`, `forge-sql`, `jira`, `confluence`, `react`, `typescript`, `vitest`

---

## 2. Project Story (Copy-Paste Into Devpost Description)

### Inspiration
Every B2B software company wins enterprise deals by signing security questionnaires (*"Do you rotate KMS master keys every 90 days?"*, *"Is MFA mandatory for admins?"*). Months later, engineering priorities shift—someone reopens a Jira ticket or tweaks a Confluence policy page from `90 days` to `365 days`. Sales and Legal are never notified. The company is suddenly breaching **$830,000+ in signed customer ARR** while sales reps unknowingly copy-paste outdated answers to *new* prospects.

We wanted security promises to **prove themselves continuously** inside the exact tools teams already live in—Jira, Confluence, Rovo, and MCP-connected desktop AI clients—with zero external servers and zero AI hallucination on compliance verdicts.

### What It Does
* **Interactive 3-Column Ripple Evidence Graph (Tab 1):** Maps every signed customer deal (*Acme Bank $480k*, *Globex Health $350k*, *Initech Financial $210k*) back to exact security attestations, live Jira issue statuses, JQL incident tripwires, Confluence policy clause fingerprints (`SHA-256`), and Atlassian Goals. When drift happens, an animated crimson ripple highlights exact exposed ARR, diffs the Confluence policy clause (`v1 → v2`, `90 days → 365 days`), lets you spawn a Jira follow-up re-attestation task in 1 click, and cleanly re-pins & re-certifies once resolved.
* **Jira Issue Panel & Confluence Byline:** Warns engineers directly inside Jira tickets (*"Protects $830,000 ARR across Acme Bank and Globex Health"*) before they regress a control, and automatically comments on drifted issues with exact customer exposure.
* **Questionnaire Workspace with Hard Guardrail (Tab 2):** Pairs incoming prospect questionnaires against live Jira and Confluence evidence using a deterministic BM25 + domain-synonym matcher (matching `"2FA"` to `"MFA"` with zero external AI calls). Stale/drifted promises are **hard-blocked (`HTTP 409`)** from being exported or recorded, while verified rows export cleanly to `.CSV` and Markdown with live Jira/Confluence citations.
* **Auto-Bind Scanner (Tab 3):** Sweeps existing Jira issues and Confluence policy sections to discover and score candidate evidence links without corrupting healthy attestations.
* **Deterministic Verdict Engine + Rovo AI (`Ask Rovo → Vouch Trust Analyst`):** Vouch strictly separates verdict computation (100% deterministic math rules—zero hallucination) from conversational delivery. Our custom `Vouch Trust Analyst` agent uses **`rovo:skill` (`vouch-playbook`)** to call live Forge actions (`get-drift-status` / `inspect-exposure-and-impact`, `find-verified-answer`, `record-questionnaire-response`, `request-or-apply-reattestation`) and translate live exposure into plain English or spawn Jira remediation tasks directly from chat.
* **External Atlassian Forge MCP (`rovo:mcp`):** Exposes Vouch's 4 live tools over Atlassian's Forge MCP endpoint (`https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea`) so external clients like **Claude Desktop** (via OAuth 2.1) pull the exact same live drift exposure outside Jira.
* **Cryptographic Audit Ledger (Tab 4):** Seals every seed, drift event, blocked/verified questionnaire export, auto-bind, and re-certification into a contiguous SHA-256 hash chain inside `@forge/sql` (`audit_ledger_v2`) with 1-click integrity verification (`PASS — 7/7 blocks verified`).

### How We Built It
* **Platform:** 100% native **Atlassian Forge** (`nodejs26.x`, `"Runs on Atlassian"` eligible — zero external network egress, `$0.00` external cost).
* **Persistence & Integrity:** `@forge/sql` (MySQL/TiDB-backed schema across `policy_spec`, `attestation`, `evidence_binding`, `questionnaire`, `questionnaire_item`, and `audit_ledger_v2` using explicit sequential `seq INT PRIMARY KEY`) + `@forge/kvs` webhook suppression leases.
* **Frontend:** React 18 + TypeScript + Vite Custom UI (`jira:globalPage`) plus Forge UI Kit 2 (`jira:issuePanel` and `confluence:contentBylineItem`).
* **Automation & AI:** Event triggers (`avi:jira:updated:issue`, `avi:jira:created:issue`, `avi:confluence:updated:page`, `avi:forge:installed:app`), async consumer queue (`drift-eval-queue`), Teamwork Graph queries with resilient REST fallback, `rovo:agent`, `rovo:skill`, and `rovo:mcp`.

### Challenges We Ran Into
* Ensuring automated webhook triggers didn't recursively invalidate claims during our own seeded mutations—solved with KVS suppression leases.
* Handling JSM project workflows safely when transitioning resolved issues back to reopened during simulated drift—solved with explicit transition probing and graceful fallback.
* Guaranteeing contiguous `#1, #2, #3...` block numbers in our SHA-256 ledger on TiDB-backed `@forge/sql` (where `AUTO_INCREMENT` jumps by 30,000)—solved with `audit_ledger_v2` using explicit sequential `seq INT PRIMARY KEY`.
* Discovering that `npx -y mcp-remote@0.19.0` triggers a `-32020 Protocol or method header mismatch` against the Forge MCP gateway, and verifying `mcp-remote@0.1.38` cleanly completes OAuth 2.1 + `tools/list` in Claude Desktop.

### Accomplishments That We're Proud Of
* Built a **1-click Zero-Config Demo Seeder** (`Seed Northwind Cloud Demo`) that auto-detects any judge's Jira project & Confluence space and creates real issues, real versioned Confluence pages, customers, and bindings in ~7 seconds—plus a clean **Reset Demo** cleanup.
* Verified **100% live end-to-end across Jira, Confluence, Rovo Chat, Forge SQL Audit Ledger, and Claude Desktop MCP** with zero external servers or paid APIs.

### What We Learned
Separating **deterministic rules** (for compliance truth) from **Rovo AI & MCP** (for plain-English delivery and action routing) eliminates hallucination risk while giving executives and sales reps instant answers anywhere they work.

### What's Next
Scheduled daily drift sweeps, multi-framework mapping (SOC 2 Type II / ISO 27001 / HIPAA), and one-click customer trust portal sharing.

---

## 3. Judge Testing Instructions ("Try It Out" / "Testing Instructions" Box)

```markdown
## 60-Second Zero-Config Judge Walkthrough

1. **Install Vouch on your Jira + Confluence test site** using our Production Installation Link.
   - **Important on the install screen:** Make sure to **check the optional `Confluence` checkbox alongside `Jira`** before clicking **Install**, so Vouch creates real versioned Confluence policy pages and live clause diffs! *(If installed on Jira-only, Vouch still works smoothly using inline Forge SQL policy specs.)* *(Runs 100% natively on Atlassian Forge — "Runs on Atlassian" zero external egress, zero external API keys.)*
2. Open **Jira → Apps → Vouch Trust Desk**.
3. Pick any existing project (auto-detected) and click **"Seed Northwind Cloud Demo (~7s)"**.
   - Seeds 6 Jira issues, 4 control policy specs (synced to Confluence if installed, or inline in Forge SQL if Jira-only), 10 security attestations, and 3 signed customer questionnaires (*Acme Bank $480k*, *Globex Health $350k*, *Initech $210k*). Everything starts **VERIFIED ($0 ARR at risk)**.
4. Open the seeded `SEC-KMS` issue in a new tab and expand **Vouch Customer Promise Impact** (`Done` / `$830,000 ARR covered`).
5. Return to Vouch Tab 1 and click **"Simulate Engineering Drift"**.
   - Watch the **Ripple Evidence Graph** turn crimson, exposing **$830,000 ARR** across Acme Bank and Globex Health, with a side-by-side **Confluence Clause Diff (`90 days → 365 days`)**. Reload the Jira ticket to see `Reopened`, red impact panel, and the automatic drift comment.
6. Open **2. Questionnaire Workspace** → click **"Load Sample 6-Question Bank Questionnaire"** → **"Match Against Live Evidence"** → **"Test Guardrail (Try Sending Blocked Row)"** to observe the hard block on drifted claims, then **"Record & Export VERIFIED Rows Only (5)"**.
7. Open **3. Auto-Bind Scanner** → click **"Scan Jira Issues & Policy Sections"** → **"Bind Selected"**.
8. Open **Ask Rovo → Vouch Trust Analyst** and ask: `Which customers are exposed and what is the ARR at risk?`
9. Return to Tab 1 → select `ATT-KMS-90` → click **"Request Re-Attestation Task"** → **"Re-Pin & Certify"** to restore **$0 ARR at risk**, then verify **4. Audit Ledger & MCP Setup → Verify Integrity** (`PASS`).
10. **To test `rovo:mcp` from Claude Desktop / Cursor / Claude Code:**
    - Enable external tools on your test site in `https://admin.atlassian.com` → **Apps → Sites → [Your Site] → Connected apps → Vouch → Tools**.
    - Connect via `npx -y mcp-remote@0.1.38 https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea` (or Claude Code HTTP MCP) and run `inspect-exposure-and-impact`.
11. Click **"Reset Demo"** at any time to cleanly delete all `vouch-demo-seed` items.
```

---

## 4. Recommended Devpost Image Gallery Uploads

Upload from `C:\Users\DELL\.gemini\antigravity\brain\2e8f883b-8551-425b-96ca-94a79f458b66\screenshots\`:
1. **`04b_drift_crimson_graph_diff.png`** *(Cover Thumbnail — Crimson Ripple Graph + 90→365 Clause Diff)*
2. **`02b_seeded_green_graph.png`** *(All-Green Baseline 3-Column Ripple Graph)*
3. **`05a_jira_panel_red.png`** *(Jira Issue Panel Reopened + Red Impact Banner)*
4. **`06_tab2_guardrail_blocked.png`** *(Tab 2 Hard Stale-Submission Guardrail)*
5. **`10_rovo_agent_chat.png`** *(Ask Rovo: Vouch Trust Analyst Live Exposure Reply)*
6. **`12b_tab4_ledger_rows_mcp.png`** *(Tab 4 SHA-256 Audit Chain + External MCP Setup)*

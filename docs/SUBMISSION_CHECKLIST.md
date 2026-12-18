# Vouch — Codegeist 2026 Submission & Launch Checklist

**Deadline:** **December 22, 2026 at 12:00 PM PST (Noon Pacific)** *(Submit at least 3 hours early!)*  
**App ID:** `ari:cloud:ecosystem::app/54775b22-b77a-49f2-995e-8ba2f4585cea` (`Vouch Studio`)  
**Demo Site:** `https://one-atlas-fkzx.atlassian.net`

---

## Part 1: Enable Judge Installation Link & External MCP Tools (Do Right Now)

### 1.1 Enable Public Judge Sharing Link (Developer Console)
1. Open [Atlassian Developer Console → Distribution](https://developer.atlassian.com/console/myapps/54775b22-b77a-49f2-995e-8ba2f4585cea/manage/distribution).
2. Go to **Distribution** → click **Edit**.
3. Switch status from *Not sharing* to **Sharing** (public installation link for external Codegeist judges!).
4. Ensure target products include **Jira** (required) and **Confluence** (optional).
5. Copy the generated **Production Installation Link** (`https://developer.atlassian.com/console/install/54775b22-b77a-49f2-995e-8ba2f4585cea?...`).
   > ⚠️ **NEVER submit this App ID #1 to the Atlassian Marketplace!** Submitting an app to Marketplace immediately disables its direct Sharing installation link.

### 1.2 Enable External `rovo:mcp` Tools on Your Demo Site (`admin.atlassian.com`)
By default, Atlassian disables third-party `rovo:mcp` tools after installation until toggled on:
1. Open `https://admin.atlassian.com` and select your organization.
2. Navigate to **Apps → Sites → `one-atlas-fkzx` → Connected apps → Vouch → Details → Tools**.
3. Toggle **"Expose tools to MCP-compatible apps"** to **Enabled**.
4. *(Optional screenshot)* Take a quick screenshot of this toggle to embed/link in your Devpost README!
5. Connect Claude Desktop, Cursor, or Claude Code to `https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea`:
   ```json
   {
     "mcpServers": {
       "vouch-trust-mcp": {
         "command": "npx",
         "args": [
           "-y",
           "mcp-remote@0.1.38",
           "https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea"
         ]
       }
     }
   }
   ```
   Complete the OAuth 2.1 prompt selecting `one-atlas-fkzx.atlassian.net` and verify `find-verified-answer`, `inspect-exposure-and-impact`, `record-questionnaire-response`, and `request-or-apply-reattestation` appear in `tools/list`.

### 1.3 Cold-Start Clean Install Test (2nd Free Atlassian Account)
1. Create a 2nd free Atlassian account (e.g., `you+test@gmail.com`) and provision a clean test site (`forge site provision` on that account, or `go.atlassian.com/cloud-dev`).
2. Paste your **Production Installation Link** in an incognito browser logged into that 2nd account.
3. Install onto **Jira** (and optionally **Confluence**).
4. Open **Apps → Vouch Trust Desk**, click **Seed Northwind Cloud Demo (~7s)**, click **Simulate Engineering Drift**, test the **Questionnaire Workspace**, and click **Reset Demo**. Confirm zero errors!

---

## Part 2: Optional 4th Bonus Track (*Best Marketplace Published App* — \$1,500 × 6)
**Only do this AFTER everything above is 100% tested and your video is recorded**, and **only** if you have a \$0-spend payment card available to link to Atlassian Billing Console (required by Atlassian to mark a Developer Space public on Marketplace, even for a \$0 Free app):
1. Copy the `vouch` folder to a separate folder `vouch-marketplace-copy`, run `forge register` to obtain a **brand-new App ID #2** (keeping App ID #1 untouched so the judge installation link stays alive!).
2. Deploy App ID #2 to `production` and submit a **Free** Marketplace listing with Privacy Policy, EULA, and Support URLs (free via GitHub Pages).
3. Paste the resulting **`ECOHELP-XXXXXX` review ticket link** into the Codegeist 2026 Marketplace bonus field on Devpost.
*(If you do not want to attach a card on file, skip Track 4 — you already compete across 21 winning slots: Main Business Teams + Best Agents + Best Atlassian MCP + Best Teamwork Graph!)*

---

## Part 3: Devpost Submission Form Copy-Paste Pack (`codegeist2026.devpost.com`)

### Basic Info
* **Project Name:** `Vouch`
* **Tagline (Elevator Pitch):**
  > Every security promise your sales team sends customers, bound to live Jira issues, policy clauses, and Atlassian Goals—catching ARR drift the instant engineering changes a control.
* **Main Category Selection:** **`Apps for Business Teams`**
* **Bonus Prizes Checked:**
  * [x] **Best Agents** (`rovo:agent` + `rovo:skill` + `action`)
  * [x] **Best App with Atlassian MCP** (`rovo:mcp` + external `SKILL.md`)
  * [x] **Best Apps with Teamwork Graph Integration** (`requestTeamworkGraph` multi-hop queries + resilient REST fallback)
  * [ ] *Best Marketplace Published App* *(check only if you generated cloned App ID #2 `ECOHELP` ticket)*
* **Built With Tags:** `atlassian-forge`, `rovo`, `atlassian-mcp`, `teamwork-graph`, `forge-sql`, `jira`, `confluence`, `react`, `typescript`

### Testing & Installation Instructions (Paste Directly Into Devpost "Try it out" / "Testing Instructions")
```markdown
## 60-Second Zero-Config Judge Walkthrough

1. **Install Vouch on your Jira + Confluence test site** using our Production Installation Link above. **Important:** On the install modal, **check the optional `Confluence` checkbox alongside `Jira`** before clicking **Install** so Vouch syncs live versioned Confluence policy pages and clause diffs (if Jira-only, it gracefully uses inline Forge SQL specs). *(Runs 100% natively on Atlassian Forge — "Runs on Atlassian" zero-egress, zero external API keys, zero external servers.)*
2. Open **Jira → Apps → Vouch Trust Desk**.
3. Pick any existing project in the dropdown (auto-selected) and click **"Seed Northwind Cloud Demo (~7s)"**.
   - Creates 6 label-tagged Jira issues, 4 control policy specs (synced to Confluence if installed, or inline in Forge SQL if Jira-only), 10 security attestations, and 3 signed customer questionnaires (*Acme Bank $480k*, *Globex Health $350k*, *Initech $210k*). Everything starts **VERIFIED**.
4. Click **"Simulate Engineering Drift"** (or manually reopen the seeded `SEC-KMS` Jira issue / edit `"90 days"` to `"365 days"` in the Policy Spec Editor).
   - Watch the **Interactive Ripple Evidence-to-ARR Graph** animate red, revealing **$830,000 ARR exposed** across Acme Bank and Globex Health with a side-by-side **Pinned vs. Live Clause Diff**.
5. Open **2. Questionnaire Workspace** → click **"Match Against Live Evidence"** → click **"Test Guardrail (Try Sending Blocked Row)"** to watch Vouch hard-block stale promises while exporting verified rows cleanly.
6. Open **Rovo Chat → Vouch Trust Analyst** to query live exposure or spawn a re-attestation task.
7. **To test `rovo:mcp` from Claude Desktop / Cursor / Claude Code:**
   - Enable MCP exposure in `admin.atlassian.com` → **Apps → Sites → [Your Site] → Connected apps → Vouch → Details → Tools → toggle "Expose tools to MCP-compatible apps" to Enabled**.
   - Connect via `npx -y mcp-remote@0.1.38 https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea` and run `find-verified-answer` or `inspect-exposure-and-impact`.
8. Click **"Reset Demo"** at any time to cleanly remove only `vouch-demo-seed` items.
```

---

## Part 4: Final Pre-Submit Verification
- [ ] YouTube demo video uploaded as **Public** (or Unlisted if permitted — **Public** is safest per rules!), length **under 5:00**.
- [ ] **Production Installation Link** tested cleanly on a 2nd Atlassian site.
- [ ] No `@forge/llm` or external paid APIs anywhere in codebase (`$0.00` spend verified).
- [ ] Submit on `https://codegeist2026.devpost.com/` before **Dec 22, 2026 at 12:00 PM PST**.

# Vouch — Codegeist 2026 Video Script & Shot Cue Sheet (~4:50)

> **Synced to `v2.3.0`** on `https://one-atlas-fkzx.atlassian.net`  
> **Target Length:** ~4 minutes 45 seconds (under the 5:00 Devpost limit)  
> **Companion Visual Guide:** See `vouch_master_guide_and_video_script.md` in your workspace brain/artifacts directory for all 18 embedded screenshots and plain-English deep dives.

---

## Pre-Recording Checklist (30 Seconds Before You Hit Record)

1. Open **Jira → Apps → Vouch Trust Desk** (`https://one-atlas-fkzx.atlassian.net/jira/apps/54775b22-b77a-49f2-995e-8ba2f4585cea/3948d057-883a-4b3d-bb97-caa691c5a758`).
2. If Northwind data is already loaded, click **`Reset Demo`** in **Tab 1** so your recording starts cleanly from the **Empty Install Welcome Card** (`01_empty_welcome.png`).
3. Close unrelated tabs and zoom Chrome to `100%` (or `90%`) so the 3-column Ripple Evidence Graph fits cleanly.
4. Keep **Claude Desktop** open in the background on a **New chat** (`vouch-trust-mcp` connected) so you can alt-tab straight to it in **Step 10b**.

---

## Shot-by-Shot Script (~4:50 Total)

### Step 1 (`0:00 – 0:20`) · Hook & Clean Empty Install
* **Screen:** Vouch Trust Desk empty welcome state (`CLSD` project + `ITO` Confluence space auto-detected).
* **Action:** Hover briefly over the welcome card, then click **`Seed Northwind Cloud Demo (~7s)`**.
* **Say:**
  > "Every SaaS company signs security questionnaires to win deals—locking in promises like rotating keys every 90 days. Months later, an engineer reopens a Jira ticket or edits a Confluence policy, and nobody tells Sales. You're silently breaking customer contracts and sending stale answers. Meet **Vouch**—built natively on Atlassian Forge. Let's seed Northwind Cloud into Jira and Confluence in one click."

---

### Step 2 (`0:20 – 0:45`) · All-Green Baseline (`10` Verified, `\$0` At Risk)
* **Screen:** **Tab 1 (`1. Ripple Evidence Graph`)** top KPIs + scrolled 3-column Ripple Graph.
* **Action:** Sweep cursor across `10` Verified, `0` Drifted, `0` Exposed, `\$0` ARR At Risk, Confluence `Synced`, Audit Chain `Verified (1)`. Scroll down to show Left (Evidence) → Center (10 Claims) → Right (3 Customers).
* **Say:**
  > "Vouch just created real Jira tickets, Confluence policies, ten security promises, and three signed contracts—Acme Bank, Globex Health, and Initech. On this Ripple Graph, every promise links live Jira tickets, Confluence sections, and Atlassian Goals straight to exact contract dollars on the right. Everything is green—zero dollars at risk."

---

### Step 3 (`0:45 – 1:05`) · Inside Jira *Before* Anything Breaks
* **Screen:** Open **`CLSD-47`** (*SEC-KMS: Rotate Customer KMS Master Keys Every 90 Days*) in a second tab and expand **`Vouch Customer Promise Impact`**.
* **Action:** Point to **`Done`** badge and green **`All 1 bound customer promise(s) VERIFIED (\$830,000 ARR covered)`**. Keep this tab open for Step 5.
* **Say:**
  > "And engineers don't have to leave Jira to see this. Inside ticket CLSD-47, our Vouch Issue Panel warns anyone looking at the ticket that it protects 830,000 dollars in customer contracts—Acme Bank and Globex Health—and right now, it's Done and verified. Watch what happens when engineering reality changes."

---

### Step 4 (`1:05 – 1:45`) · Simulating Drift (`90 Days → 365 Days`) & Instant Ripple
* **Screen:** Back in **Tab 1 (`1. Ripple Evidence Graph`)**.
* **Action:** Click **`Simulate Engineering Drift`**. Show KPIs flip to **`1` Drifted**, **`2` Customers Exposed**, **`\$830,000` ARR At Risk**. Click **`ATT-KMS-90`** in the center column and point to **Clause Diff (`v1 → v2`)** showing `90 days` removed (red) and `365 days` added (green).
* **Say:**
  > "Let's simulate engineering drift. Behind the scenes, the Jira KMS ticket just reopened, and the Confluence encryption policy silently changed key rotation from 90 days to 365 days. Instantly, Vouch ripples crimson across the graph: one drifted claim, two exposed customers, 830,000 dollars at risk—while Initech stays green because it never bound that claim. And the inspector diffs the exact Confluence clause, v1 to v2: 90 days to 365 days."

---

### Step 5 (`1:45 – 2:05`) · Live Proof Inside Jira (`CLSD-47` Reopened + Comment)
* **Screen:** Switch back to the **`CLSD-47`** Jira tab and hit Reload (`F5`).
* **Action:** Point to **`Reopened`** status, red **`Vouch Customer Promise Impact`** card, and scroll down to the **`Vouch Drift Alert`** comment.
* **Say:**
  > "Back in Jira CLSD-47, engineers see the truth immediately: status is Reopened, the Vouch panel is red, and Vouch posted an automatic comment naming Acme Bank, Globex Health, and 830,000 dollars exposed—all triggered by live webhooks."

---

### Step 6 (`2:05 – 2:30`) · Tab 2 Smart Matching & Hard Stale-Answer Guardrail
* **Screen:** Return to Vouch → **Tab 2 (`2. Questionnaire Workspace`)**.
* **Action:** Enter **`Meridian Bank`** and **`620000`**. Click **`Load Sample 6-Question Bank Questionnaire`**, click **`Match Against Live Evidence`**, then click **`Test Guardrail (Try Sending Blocked Row)`** to show **`GUARDRAIL BLOCKED STALE SUBMISSION`**.
* **Say:**
  > "Next, let's protect new deals. In Tab 2, prospect Meridian Bank—620,000 dollars—sends a 6-question checklist. Vouch's built-in keyword and synonym matcher pairs every question against live Jira and Confluence proof—even matching '2FA' to 'MFA'—and locks Question 1 because KMS drifted. Try sending that stale row anyway, and our guardrail blocks it cold."

---

### Step 7 (`2:30 – 2:50`) · Exporting Verified-Only Answers
* **Screen:** Still in **Tab 2**.
* **Action:** Click **`Record & Export VERIFIED Rows Only (5)`**. Show the green **`Verified Response Recorded & Ready`** card with **`Download .CSV`**, **`Copy Markdown`**, and **`View on Ripple Graph →`**.
* **Say:**
  > "Sales can still move fast safely: clicking Record and Export Verified Rows Only saves and exports just the five proven answers—with live Jira and Confluence citations attached—and logs Meridian Bank's 620,000-dollar commitment to our audit chain."

---

### Step 8 (`2:50 – 3:05`) · Tab 3 Auto-Bind Scanner
* **Screen:** **Tab 3 (`3. Auto-Bind Scanner`)**.
* **Action:** Click **`Scan Jira Issues & Policy Sections`** to display the 20 ranked candidates.
* **Say:**
  > "How does a company onboard existing work? In Tab 3, the Auto-Bind Scanner sweeps across live Jira issues and Confluence sections and discovers 20 candidate evidence links with ranked match scores—ready for one-click review."

---

### Step 9 (`3:05 – 3:20`) · Applying Auto-Bind Safely
* **Screen:** **Tab 3** → quick glance at **Tab 1** KPIs.
* **Action:** Click **`Bind Selected (20)`**, show **`Successfully Bound 20 New Evidence Link(s)`**, then click **Tab 1** showing `1 Drifted` / `\$830,000` remains intact.
* **Say:**
  > "With one click on Bind Selected, Vouch saves those 20 links directly to our Forge SQL store and logs it—without breaking any existing healthy claims."

---

### Step 10 (`3:20 – 3:55`) · Ask Rovo AI (`Vouch Trust Analyst`)
* **Screen:** Top right **`Ask Rovo`** → **`Vouch Trust Analyst`**.
* **Action:** Ask: `Which customers are exposed and what is the ARR at risk?` Let Rovo stream its live reply (**`2 signed customers`**, **`\$830,000 USD`**, *Acme Bank*, *Globex Health*) while pointing out how it calls Vouch's live Forge actions.
* **Say:**
  > "Not everyone on a business team wants to read graphs—executives and account managers just want fast, trustworthy answers. So we built a custom Rovo Agent called the Vouch Trust Analyst, powered by a built-in Rovo Skill and four live Forge actions. Unlike a generic chatbot that guesses from old text, our Rovo Skill forces the agent to call Vouch's live database in real time. Our math engine decides compliance deterministically, and Rovo translates those verified facts into plain English—naming the two exposed customers, Acme Bank and Globex Health, the exact 830,000 dollars at risk, and it can even kick off a Jira remediation task right from chat."

---

### Step 10b (`3:55 – 4:15`) · Live Outside-Jira Proof: Claude Desktop via Atlassian MCP
* **Screen:** Alt-tab to **Claude Desktop** (while Jira is *still* drifted at `\$830,000`).
* **Mental Anchors (speak naturally, don't read stiffly):**
  1. *"I'm leaving Jira completely — I'm just in Claude Desktop on my laptop."*
  2. *"Claude isn't guessing — watch it call Vouch's live MCP tool over OAuth."*
  3. *"Same live answer: Acme Bank and Globex Health, 830,000 dollars at risk."*
* **Action:** Briefly click **Search and tools** to show **`vouch-trust-mcp`**, then paste: `Use Vouch to inspect current drift exposure and tell me which signed customers and ARR are at risk.`
* **Say (casual sample):**
  > "Now here's the really cool part—I'm going to leave Jira completely and open Claude Desktop on my laptop. Because we plugged Vouch into Atlassian's MCP server, Claude isn't guessing. Watch it call Vouch live and pull the exact same answer: Acme Bank and Globex Health, 830,000 dollars at risk."

---

### Step 11 (`4:15 – 4:35`) · Closing the Loop & Resolving Back to `\$0`
* **Screen:** **Tab 1 (`1. Ripple Evidence Graph`)** with **`ATT-KMS-90`** selected in the Right Inspector.
* **Action:** Click **`Request Re-Attestation Task`** (spawns **`CLSD-52`**), then click **`Re-Pin & Certify`**. Show KPIs snap to **`10` Verified**, **`0` Drifted**, **`\$0` ARR At Risk**, and scroll down to show the all-green graph covering all 4 customers.
* **Say:**
  > "Closing the loop takes seconds. Clicking Request Re-Attestation Task opens follow-up ticket CLSD-52 for engineering review. Once reviewed and updated, clicking Re-Pin and Certify restores CLSD-47 to Done, pins the approved Confluence policy fingerprint, and drops Contract ARR At Risk straight back to zero dollars—covering all four customers cleanly."

---

### Step 12 (`4:35 – 4:50`) · Tab 4 Audit Ledger & Closing
* **Screen:** **Tab 4 (`4. Audit Ledger & MCP Setup`)**.
* **Action:** Click **`Verify Integrity`**, highlight **`PASS — 7/7 blocks verified`** + sequential `#1`–`#7` rows + External MCP setup block.
* **Say:**
  > "Finally, in Tab 4, every single action we took is sealed in a tamper-evident SHA-256 hash chain inside Forge SQL—7 of 7 blocks verified. Zero external servers, zero data egress, 100% Runs on Atlassian. That's Vouch—security promises that prove themselves continuously."

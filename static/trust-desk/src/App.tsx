import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import { RippleGraph } from './components/RippleGraph';
import type {
  AutoBindSuggestion,
  DashboardSnapshot,
  PolicySpec,
  Verdict,
} from './types';

type TabKey = 'graph' | 'questionnaire' | 'autobind' | 'ledger';

interface MatchedRow {
  rawQuestion: string;
  matched: boolean;
  attestationId: string | null;
  canonicalQuestion: string | null;
  domain: string | null;
  score: number;
  verdict: string;
  usable: boolean;
  answerText: string | null;
  frameworkRefs: string | null;
  blockReason: string | null;
}

const SAMPLE_BANK_QUESTIONS = [
  'How frequently are KMS encryption keys rotated?',
  'Is customer data encrypted at rest with AES-256 and TLS 1.3 in transit?',
  'Do you enforce 2FA / multi-factor authentication for production access?',
  'What is your customer security breach notification SLA?',
  'Do you perform annual external penetration testing?',
  'What are your tested Disaster Recovery RTO and RPO targets?',
].join('\n');

const EXTERNAL_SKILL_SNIPPET = `---
name: vouch-trust-verification
description: Verify customer security answers and pre-flight blast radius via Vouch MCP.
---
1. For each bank questionnaire row, call \`find-verified-answer\`.
2. Quote \`answerText\` verbatim ONLY when \`status === "VERIFIED_USABLE"\`.
3. If \`BLOCKED_STALE\`, mark "PENDING INFOSEC RE-ATTESTATION" and call \`request-or-apply-reattestation\`.
4. Call \`record-questionnaire-response\` to lock verified answers against deal ARR.
5. In Cursor/VS Code before editing security code, call \`inspect-exposure-and-impact\`.`;

function verdictPillClass(verdict: Verdict | string): string {
  switch (verdict) {
    case 'VERIFIED':
      return 'v-pill v-pill--success';
    case 'AGING':
      return 'v-pill v-pill--warning';
    case 'ORPHANED':
      return 'v-pill v-pill--purple';
    case 'DRIFTED':
    case 'INVALIDATED':
      return 'v-pill v-pill--danger';
    default:
      return 'v-pill';
  }
}

function computeSimpleLineDiff(pinnedText: string, observedText: string) {
  const split = (t: string) =>
    t
      .split(/\r?\n|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const pLines = split(pinnedText);
  const oLines = split(observedText);
  const pSet = new Set(pLines.map((l) => l.toLowerCase()));
  const oSet = new Set(oLines.map((l) => l.toLowerCase()));
  return {
    removed: pLines.filter((l) => !oSet.has(l.toLowerCase())),
    added: oLines.filter((l) => !pSet.has(l.toLowerCase())),
  };
}

export const App: React.FC = () => {
  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'danger' | 'info'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('graph');

  const [projectKey, setProjectKey] = useState<string>('');
  const [spaceKey, setSpaceKey] = useState<string>('');
  const [selectedAttId, setSelectedAttId] = useState<string | null>(null);

  // Policy Spec inline editor
  const [editingSpecId, setEditingSpecId] = useState<string>('');
  const [editingMarkdown, setEditingMarkdown] = useState<string>('');

  // Questionnaire workspace
  const [questionsText, setQuestionsText] = useState<string>(SAMPLE_BANK_QUESTIONS);
  const [matchedRows, setMatchedRows] = useState<MatchedRow[]>([]);
  const [customerName, setCustomerName] = useState<string>('Meridian Bank');
  const [customerArr, setCustomerArr] = useState<string>('620000');
  const [guardrailResult, setGuardrailResult] = useState<{
    blocked: boolean;
    message: string;
    blockedIds?: string[];
  } | null>(null);
  const [exportedPack, setExportedPack] = useState<{
    customer: string;
    arrUsd: number;
    count: number;
    csv: string;
    markdown: string;
  } | null>(null);

  // Auto-bind scanner
  const [autoSuggestions, setAutoSuggestions] = useState<AutoBindSuggestion[]>([]);
  const [selectedSugIds, setSelectedSugIds] = useState<Set<string>>(new Set());
  const [recentlyBound, setRecentlyBound] = useState<AutoBindSuggestion[]>([]);

  const loadDashboard = useCallback(async () => {
    try {
      const snap = await invoke<DashboardSnapshot>('getDashboard');
      setData(snap);
      if (snap.selectedProjectKey) {
        setProjectKey((prev) => prev || snap.selectedProjectKey || '');
      }
      if (snap.selectedSpaceKey) {
        setSpaceKey((prev) => prev || snap.selectedSpaceKey || '');
      }
      if (snap.attestations.length > 0) {
        setSelectedAttId((prev) => {
          if (prev && snap.attestations.some((a) => a.id === prev)) return prev;
          const drifted = snap.attestations.find((a) => a.verdict !== 'VERIFIED');
          return drifted?.id ?? snap.attestations[0].id;
        });
      } else {
        setSelectedAttId(null);
      }
      if (snap.specs.length > 0) {
        setEditingSpecId((prev) => {
          const target = snap.specs.find((s) => s.specId === prev) ?? snap.specs[0];
          setEditingMarkdown(target.contentMarkdown);
          return target.specId;
        });
      }
    } catch (err) {
      setBanner({
        type: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load Vouch dashboard.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void view.theme.enable().catch(() => undefined);
    void loadDashboard();
  }, [loadDashboard]);

  const selectedAtt = useMemo(
    () => data?.attestations.find((a) => a.id === selectedAttId) ?? null,
    [data, selectedAttId]
  );

  const selectedBindings = useMemo(
    () => data?.bindings.filter((b) => b.attestationId === selectedAttId) ?? [],
    [data, selectedAttId]
  );

  const verifiedCount = useMemo(
    () => data?.attestations.filter((a) => a.verdict === 'VERIFIED').length ?? 0,
    [data]
  );

  const driftedCount = useMemo(
    () => data?.attestations.filter((a) => a.verdict !== 'VERIFIED').length ?? 0,
    [data]
  );

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusyMsg(label);
    setBanner(null);
    try {
      await fn();
    } catch (err) {
      setBanner({
        type: 'danger',
        text: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSeed = () =>
    runAction('Seeding Northwind Cloud Trust Program (Jira + Policy Specs + Customers)...', async () => {
      const res = await invoke<{
        projectKey: string;
        confluenceSeeded: boolean;
        issuesCreated: string[];
        attestationsCreated: number;
      }>('seedDemo', {
        projectKey: projectKey || undefined,
        spaceKey: spaceKey || undefined,
      });
      await loadDashboard();
      setBanner({
        type: 'success',
        text: `Seeded ${res.attestationsCreated} attestations & ${res.issuesCreated.length} Jira issues in ${res.projectKey}${res.confluenceSeeded ? ' + synced Confluence policy pages' : ' (Jira-Only SQL Spec mode)'}. All promises start VERIFIED.`,
      });
    });

  const handleSimulateDrift = () =>
    runAction('Simulating engineering reopening KMS issue & mutating policy clause...', async () => {
      const res = await invoke<{
        mutatedIssueKey: string | null;
        exposedArrUsd: number;
        exposedCustomers: number;
      }>('simulateDrift');
      await loadDashboard();
      setActiveTab('graph');
      setBanner({
        type: 'danger',
        text: `DRIFT DETECTED: ${res.mutatedIssueKey ?? 'KMS issue'} reopened & Rotation clause changed (90d → 365d). ${res.exposedCustomers} signed customer(s) holding $${res.exposedArrUsd.toLocaleString()} ARR now hold false security promises!`,
      });
    });

  const handleReverify = () =>
    runAction('Re-verifying live Jira, Policy Spec, and Teamwork Graph bindings...', async () => {
      const res = await invoke<{
        evaluatedCount: number;
        changedVerdicts: number;
        exposedArrUsd: number;
      }>('reverifyAll');
      await loadDashboard();
      setBanner({
        type: res.exposedArrUsd > 0 ? 'danger' : 'success',
        text: `Evaluated ${res.evaluatedCount} live bindings (${res.changedVerdicts} verdict change(s)). Exposed ARR: $${res.exposedArrUsd.toLocaleString()}.`,
      });
    });

  const handleReset = () =>
    runAction('Resetting Vouch demo data & cleaning seeded issues/pages...', async () => {
      const res = await invoke<{ deletedIssues: number; deletedPages: number }>('resetDemo');
      setMatchedRows([]);
      setGuardrailResult(null);
      setExportedPack(null);
      setAutoSuggestions([]);
      setRecentlyBound([]);
      await loadDashboard();
      setBanner({
        type: 'info',
        text: `Demo reset cleanly (${res.deletedIssues} seeded Jira issues, ${res.deletedPages} Confluence pages removed).`,
      });
    });

  const handleSaveSpec = () =>
    runAction('Saving Policy Spec & running live drift evaluation...', async () => {
      await invoke('updatePolicySpec', {
        specId: editingSpecId,
        contentMarkdown: editingMarkdown,
      });
      await loadDashboard();
      setBanner({
        type: 'info',
        text: 'Policy Spec updated and evaluated across all bound customer attestations.',
      });
    });

  const handleReattest = (attestationId: string, mode: 'REQUEST_TASK' | 'REPIN') =>
    runAction(
      mode === 'REQUEST_TASK'
        ? 'Creating Jira re-attestation task for Teamwork Graph owner...'
        : 'Re-pinning attestation hashes to current verified evidence...',
      async () => {
        const res = await invoke<{
          ok: boolean;
          createdTaskKey?: string | null;
          assignedOwner?: string;
        }>('reattestAction', {
          attestationId,
          mode,
          reason:
            mode === 'REQUEST_TASK'
              ? 'Customer ARR exposed after policy/ticket drift'
              : 'Reviewed live evidence and re-certified',
        });
        await loadDashboard();
        setBanner({
          type: 'success',
          text:
            mode === 'REQUEST_TASK'
              ? `Spawned Jira re-attestation task ${res.createdTaskKey ?? ''} assigned to ${res.assignedOwner ?? 'owner'}.`
              : `Re-pinned ${attestationId} to current evidence and sealed SHA-256 audit block.`,
        });
      }
    );

  const handleMatchQuestions = () =>
    runAction('Matching security questions against live attested evidence...', async () => {
      setGuardrailResult(null);
      setExportedPack(null);
      const rows = await invoke<MatchedRow[]>('matchQuestions', { questionsText });
      setMatchedRows(rows);
    });

  const handleRecordVerified = () =>
    runAction('Recording verified questionnaire response...', async () => {
      setGuardrailResult(null);
      const verifiedRows = matchedRows.filter((r) => r.usable && r.attestationId);
      const verifiedIds = Array.from(new Set(verifiedRows.map((r) => r.attestationId!)));
      if (verifiedIds.length === 0) {
        throw new Error('No VERIFIED answers available to record.');
      }
      const arrNum = Number(customerArr) || 0;
      const res = await invoke<{
        ok: boolean;
        recordedCount?: number;
        error?: string;
      }>('recordQuestionnaire', {
        customer: customerName,
        arrUsd: arrNum,
        attestationIds: verifiedIds.join(','),
      });
      if (!res.ok) {
        throw new Error(res.error ?? 'Questionnaire recording blocked.');
      }

      const csvEscape = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const csvLines = [
        'Question,Verdict,Framework References,Approved Answer',
        ...verifiedRows.map((r) =>
          [
            csvEscape(r.rawQuestion),
            csvEscape('VERIFIED'),
            csvEscape(r.frameworkRefs ?? ''),
            csvEscape(r.answerText ?? ''),
          ].join(',')
        ),
      ];
      const mdLines = [
        `# Verified Security Questionnaire Export — ${customerName} ($${arrNum.toLocaleString()} ARR)`,
        ...verifiedRows.map(
          (r, i) =>
            `\n### ${i + 1}. ${r.rawQuestion}\n- **Status:** VERIFIED (${r.frameworkRefs ?? 'N/A'})\n- **Answer:** ${r.answerText ?? ''}`
        ),
      ];

      setExportedPack({
        customer: customerName,
        arrUsd: arrNum,
        count: verifiedRows.length,
        csv: csvLines.join('\n'),
        markdown: mdLines.join('\n'),
      });
      await loadDashboard();
      setBanner({
        type: 'success',
        text: `Recorded & exported ${verifiedRows.length} VERIFIED answers for ${customerName} ($${arrNum.toLocaleString()} ARR). Stale/drifted rows were excluded.`,
      });
    });

  const handleTestBlockedExport = () =>
    runAction('Testing Vouch guardrail with a drifted attestation ID...', async () => {
      const drifted = matchedRows.find((r) => !r.usable && r.attestationId);
      if (!drifted?.attestationId) {
        const msg =
          'All matched answers are currently VERIFIED. Click "Simulate Engineering Drift" above first, re-match, then test the guardrail!';
        setGuardrailResult({ blocked: false, message: msg });
        setBanner({ type: 'info', text: msg });
        return;
      }
      const res = await invoke<{
        ok: boolean;
        error?: string;
        blockedStaleItems?: Array<{ id: string; verdict: string; question: string }>;
      }>('recordQuestionnaire', {
        customer: customerName,
        arrUsd: Number(customerArr) || 0,
        attestationIds: drifted.attestationId,
      });
      const msg = res.ok
        ? 'Unexpectedly allowed'
        : `GUARDRAIL ENFORCED: ${res.error ?? 'Blocked drifted attestation.'} (Rejected: ${drifted.attestationId})`;
      setGuardrailResult({
        blocked: !res.ok,
        message: msg,
        blockedIds: res.blockedStaleItems?.map((b) => `${b.id} [${b.verdict}]`) ?? [
          drifted.attestationId,
        ],
      });
      setBanner({
        type: 'danger',
        text: msg,
      });
    });

  const handleScanAutoBind = () =>
    runAction('Scanning Jira issues & policy spec clauses for unlinked evidence...', async () => {
      setRecentlyBound([]);
      const res = await invoke<{
        scannedIssues: number;
        scannedSpecs: number;
        suggestions: AutoBindSuggestion[];
      }>('scanAutoBind');
      setAutoSuggestions(res.suggestions);
      setSelectedSugIds(new Set(res.suggestions.map((s) => s.id)));
      setBanner({
        type: 'info',
        text: `Scanned ${res.scannedIssues} Jira issues and ${res.scannedSpecs} policy specs — found ${res.suggestions.length} candidate binding(s).`,
      });
    });

  const handleApplyAutoBind = () =>
    runAction('Binding selected evidence links...', async () => {
      const picked = autoSuggestions.filter((s) => selectedSugIds.has(s.id));
      const res = await invoke<{ addedCount: number }>('applyAutoBind', {
        suggestions: picked,
      });
      setAutoSuggestions([]);
      setRecentlyBound(picked);
      await loadDashboard();
      setBanner({
        type: 'success',
        text: `Applied ${res.addedCount} new evidence binding(s) and re-evaluated verdicts.`,
      });
    });

  const selectSpecForEdit = (spec: PolicySpec) => {
    setEditingSpecId(spec.specId);
    setEditingMarkdown(spec.contentMarkdown);
  };

  if (loading) {
    return (
      <div className="v-shell">
        <div className="v-card">Loading Vouch Trust Desk...</div>
      </div>
    );
  }

  const isEmpty = !data || data.attestations.length === 0;

  return (
    <div className="v-shell">
      {/* Header */}
      <header className="v-header">
        <div className="v-title-group">
          <div className="v-logo">V</div>
          <div>
            <h1 className="v-title">Vouch — Live Security-Promise Drift &amp; ARR Radar</h1>
            <p className="v-subtitle">
              Every customer security answer bound to live Jira issues, policy clauses, and Atlassian Goals
            </p>
          </div>
        </div>
        <div className="v-badges">
          <span
            className={
              data?.graphSourceMode === 'TEAMWORK_GRAPH_LIVE'
                ? 'v-pill v-pill--success'
                : 'v-pill v-pill--info'
            }
          >
            Graph: {data?.graphSourceMode === 'TEAMWORK_GRAPH_LIVE' ? 'Teamwork Graph Live' : 'Jira/Confluence REST Adapter'}
          </span>
          <span className={data?.hasConfluence ? 'v-pill v-pill--success' : 'v-pill v-pill--warning'}>
            {data?.hasConfluence ? 'Confluence: Synced' : 'Specs: Jira-Only SQL Mode'}
          </span>
          <span className={data?.chainCheck.valid ? 'v-pill v-pill--success' : 'v-pill v-pill--danger'}>
            Audit Chain: {data?.chainCheck.valid ? `Verified (${data.chainCheck.checkedCount})` : 'Tamper Detected'}
          </span>
        </div>
      </header>

      <div className="v-toast-sticky">
        {busyMsg && (
          <div className="v-banner v-banner--info">
            <strong>Working:</strong> {busyMsg}
          </div>
        )}

        {banner && (
          <div className={`v-banner v-banner--${banner.type}`}>
            <span>{banner.text}</span>
            <button className="v-btn" onClick={() => setBanner(null)}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Empty State / 1-Click Seeder */}
      {isEmpty ? (
        <div className="v-card" style={{ padding: 24 }}>
          <h2 style={{ marginTop: 0 }}>Welcome! Seed the &ldquo;Northwind Cloud&rdquo; Trust Program (~7s)</h2>
          <p style={{ color: 'var(--v-text-subtle)', maxWidth: 780 }}>
            Populate 6 real Jira security issues, 4 control policy standards (mirrored to Confluence if connected),
            10 security attestations with 18 live evidence bindings, and 3 signed customer questionnaires
            (<strong>Acme Bank $480k</strong>, <strong>Globex Health $350k</strong>, <strong>Initech $210k</strong>).
            Zero external API keys or admin project creation required.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end', marginTop: 14 }}>
            <div style={{ minWidth: 220 }}>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                Target Jira Project
              </label>
              <select
                className="v-select"
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value)}
              >
                {(data?.projects ?? []).map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            {data?.hasConfluence && (data.spaces.length > 0) && (
              <div style={{ minWidth: 220 }}>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                  Target Confluence Space
                </label>
                <select
                  className="v-select"
                  value={spaceKey}
                  onChange={(e) => setSpaceKey(e.target.value)}
                >
                  {data.spaces.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.key} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              className="v-btn v-btn--primary"
              onClick={handleSeed}
              disabled={Boolean(busyMsg) || (data?.projects.length ?? 0) === 0}
            >
              Seed Northwind Cloud Demo (~7s)
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 5 KPI Cards */}
          <section className="v-kpis">
            <div className="v-kpi">
              <div className="v-kpi-label">Attested Claims</div>
              <div className="v-kpi-val">{data.attestations.length}</div>
            </div>
            <div className="v-kpi">
              <div className="v-kpi-label">Verified Green</div>
              <div className="v-kpi-val" style={{ color: 'var(--v-success-text)' }}>
                {verifiedCount}
              </div>
            </div>
            <div className={`v-kpi ${driftedCount > 0 ? 'v-kpi--danger' : ''}`}>
              <div className="v-kpi-label">Drifted / Broken</div>
              <div className="v-kpi-val">{driftedCount}</div>
            </div>
            <div className={`v-kpi ${data.exposure.totalExposedCustomers > 0 ? 'v-kpi--danger' : ''}`}>
              <div className="v-kpi-label">Customers Exposed</div>
              <div className="v-kpi-val">{data.exposure.totalExposedCustomers}</div>
            </div>
            <div className={`v-kpi ${data.exposure.totalExposedArrUsd > 0 ? 'v-kpi--danger' : ''}`}>
              <div className="v-kpi-label">Contract ARR At Risk</div>
              <div className="v-kpi-val">${data.exposure.totalExposedArrUsd.toLocaleString()}</div>
            </div>
          </section>

          {/* Exposed Customer Alert Banner */}
          {data.exposure.totalExposedArrUsd > 0 && (
            <div className="v-banner v-banner--danger">
              <div>
                <strong>CUSTOMER EXPOSURE DETECTED:</strong>{' '}
                {data.exposure.customers
                  .map(
                    (c) =>
                      `${c.customer} ($${(c.arrUsd / 1000).toFixed(0)}k ARR — ${c.exposedAttestations.length} false claim(s))`
                  )
                  .join(' • ')}
              </div>
              <button
                className="v-btn v-btn--danger"
                onClick={() => {
                  const firstBroken = data.attestations.find((a) => a.verdict !== 'VERIFIED');
                  if (firstBroken) setSelectedAttId(firstBroken.id);
                  setActiveTab('graph');
                }}
              >
                Inspect Broken Clause Diff
              </button>
            </div>
          )}

          {/* Toolbar */}
          <div className="v-toolbar">
            <div className="v-tabs">
              <button
                className={`v-tab ${activeTab === 'graph' ? 'v-tab--active' : ''}`}
                onClick={() => setActiveTab('graph')}
              >
                1. Ripple Evidence Graph
              </button>
              <button
                className={`v-tab ${activeTab === 'questionnaire' ? 'v-tab--active' : ''}`}
                onClick={() => setActiveTab('questionnaire')}
              >
                2. Questionnaire Workspace
              </button>
              <button
                className={`v-tab ${activeTab === 'autobind' ? 'v-tab--active' : ''}`}
                onClick={() => setActiveTab('autobind')}
              >
                3. Auto-Bind Scanner
              </button>
              <button
                className={`v-tab ${activeTab === 'ledger' ? 'v-tab--active' : ''}`}
                onClick={() => setActiveTab('ledger')}
              >
                4. Audit Ledger &amp; MCP Setup
              </button>
            </div>

            <div className="v-actions">
              <button
                className="v-btn v-btn--danger"
                onClick={handleSimulateDrift}
                disabled={Boolean(busyMsg)}
              >
                Simulate Engineering Drift
              </button>
              <button
                className="v-btn v-btn--primary"
                onClick={handleReverify}
                disabled={Boolean(busyMsg)}
              >
                Re-Verify Live
              </button>
              <button className="v-btn" onClick={handleReset} disabled={Boolean(busyMsg)}>
                Reset Demo
              </button>
            </div>
          </div>

          {/* TAB 1: Ripple Graph + Inspector Drawer */}
          {activeTab === 'graph' && (
            <div className="v-grid-main">
              <div className="v-card">
                <div className="v-card-title">
                  <span>Interactive Evidence-to-Customer ARR Ripple Graph</span>
                  <span style={{ fontSize: 11, color: 'var(--v-text-subtlest)', fontWeight: 500 }}>
                    Click any node to inspect pinned clause diff &amp; customer impact
                  </span>
                </div>
                <RippleGraph
                  attestations={data.attestations}
                  bindings={data.bindings}
                  questionnaires={data.questionnaires}
                  questionnaireItems={data.questionnaireItems}
                  selectedAttestationId={selectedAttId}
                  onSelectAttestation={(id) => setSelectedAttId(id)}
                />
              </div>

              {/* Right Inspector & Spec Editor */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {selectedAtt && (
                  <div className="v-card">
                    <div className="v-card-title">
                      <span>{selectedAtt.domain} Claim Inspector</span>
                      <span className={verdictPillClass(selectedAtt.verdict)}>
                        {selectedAtt.verdict}
                      </span>
                    </div>

                    <div style={{ fontWeight: 700, marginBottom: 6 }}>
                      {selectedAtt.canonicalQuestion}
                    </div>
                    <div
                      style={{
                        background: 'var(--v-surface-sunken)',
                        padding: 10,
                        borderRadius: 6,
                        marginBottom: 8,
                        border: '1px solid var(--v-border)',
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--v-text-subtlest)' }}>
                        APPROVED CUSTOMER-FACING ANSWER
                      </div>
                      <div style={{ marginTop: 4 }}>{selectedAtt.answerText}</div>
                    </div>

                    <div style={{ fontSize: 11, color: 'var(--v-text-subtle)', marginBottom: 10 }}>
                      <strong>Frameworks:</strong> {selectedAtt.frameworkRefs}
                      <br />
                      <strong>Owner:</strong> {selectedAtt.ownerDisplayName} ({selectedAtt.ownerTeamName})
                    </div>

                    <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 6 }}>
                      BOUND EVIDENCE ({selectedBindings.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                      {selectedBindings.map((b) => {
                        const diff =
                          b.kind === 'SPEC_SECTION' && b.verdict !== 'VERIFIED'
                            ? computeSimpleLineDiff(b.pinnedText, b.observedText)
                            : null;
                        return (
                          <div key={b.id} className="v-diff-box">
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 4,
                              }}
                            >
                              <strong>
                                {b.kind}: {b.targetLabel}
                              </strong>
                              <span className={verdictPillClass(b.verdict)}>{b.verdict}</span>
                            </div>
                            <div style={{ color: 'var(--v-text-subtle)' }}>{b.detailMessage}</div>
                            {diff && (diff.removed.length > 0 || diff.added.length > 0) && (
                              <div style={{ marginTop: 6 }}>
                                {diff.removed.map((line, i) => (
                                  <div key={`r-${i}`} className="v-diff-rem">
                                    - {line}
                                  </div>
                                ))}
                                {diff.added.map((line, i) => (
                                  <div key={`a-${i}`} className="v-diff-add">
                                    + {line}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button
                        className="v-btn v-btn--primary"
                        onClick={() => handleReattest(selectedAtt.id, 'REQUEST_TASK')}
                        disabled={Boolean(busyMsg)}
                      >
                        Request Re-Attestation Task
                      </button>
                      <button
                        className="v-btn v-btn--success"
                        onClick={() => handleReattest(selectedAtt.id, 'REPIN')}
                        disabled={Boolean(busyMsg)}
                      >
                        Re-Pin &amp; Certify
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Policy Spec Editor (Works in Jira-Only AND syncs to Confluence!) */}
                {data.specs.length > 0 && (
                  <div className="v-card">
                    <div className="v-card-title">
                      <span>Inline Policy Control Spec Editor</span>
                      <select
                        className="v-select v-select-inline"
                        value={editingSpecId}
                        onChange={(e) => {
                          const found = data.specs.find((s) => s.specId === e.target.value);
                          if (found) selectSpecForEdit(found);
                        }}
                      >
                        {data.specs.map((s) => (
                          <option key={s.specId} value={s.specId}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p style={{ fontSize: 11, color: 'var(--v-text-subtle)', marginTop: 0 }}>
                      Edit a policy clause below (e.g. change <code>90 days</code> to <code>365 days</code>) to trigger
                      real-time section-hash drift{data.hasConfluence ? ' and sync back to Confluence' : ''}.
                    </p>
                    <textarea
                      className="v-textarea v-mono"
                      rows={7}
                      value={editingMarkdown}
                      onChange={(e) => setEditingMarkdown(e.target.value)}
                    />
                    <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        className="v-btn v-btn--primary"
                        onClick={handleSaveSpec}
                        disabled={Boolean(busyMsg)}
                      >
                        Save Policy Spec &amp; Re-Verify
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Questionnaire Workspace */}
          {activeTab === 'questionnaire' && (
            <div className="v-card">
              <div className="v-card-title">
                <span>Guarded Security Questionnaire Workspace</span>
                <button
                  className="v-btn"
                  onClick={() => setQuestionsText(SAMPLE_BANK_QUESTIONS)}
                >
                  Load Sample 6-Question Bank Questionnaire
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 14, marginBottom: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                    Customer Questions (1 per line — matched deterministically via BM25 + security synonyms)
                  </label>
                  <textarea
                    className="v-textarea"
                    rows={6}
                    value={questionsText}
                    onChange={(e) => setQuestionsText(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                      Customer Name
                    </label>
                    <input
                      className="v-input"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                      Deal ARR (USD)
                    </label>
                    <input
                      className="v-input"
                      type="number"
                      value={customerArr}
                      onChange={(e) => setCustomerArr(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                      className="v-btn v-btn--primary"
                      onClick={handleMatchQuestions}
                      disabled={Boolean(busyMsg)}
                    >
                      Match Against Live Evidence
                    </button>
                  </div>
                </div>
              </div>

              {matchedRows.length > 0 && (
                <>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                    <button
                      className="v-btn v-btn--success"
                      onClick={handleRecordVerified}
                      disabled={Boolean(busyMsg)}
                    >
                      Record &amp; Export VERIFIED Rows Only ({matchedRows.filter((r) => r.usable).length})
                    </button>
                    <button
                      className="v-btn v-btn--danger"
                      onClick={handleTestBlockedExport}
                      disabled={Boolean(busyMsg)}
                    >
                      Test Guardrail (Try Sending Blocked Row)
                    </button>
                  </div>

                  {guardrailResult && (
                    <div
                      className={`v-banner ${guardrailResult.blocked ? 'v-banner--danger' : 'v-banner--info'}`}
                      style={{ marginBottom: 12 }}
                    >
                      <div>
                        <strong>
                          {guardrailResult.blocked
                            ? 'GUARDRAIL BLOCKED STALE SUBMISSION'
                            : 'Guardrail Check Note'}
                        </strong>
                        <div style={{ marginTop: 2 }}>{guardrailResult.message}</div>
                        {guardrailResult.blockedIds && guardrailResult.blockedIds.length > 0 && (
                          <div className="v-mono" style={{ marginTop: 4 }}>
                            Rejected IDs: {guardrailResult.blockedIds.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {exportedPack && (
                    <div className="v-banner v-banner--success" style={{ marginBottom: 12 }}>
                      <div>
                        <strong>
                          Verified Response Recorded &amp; Ready for {exportedPack.customer} ($
                          {exportedPack.arrUsd.toLocaleString()} ARR)
                        </strong>
                        <div style={{ marginTop: 2 }}>
                          Saved {exportedPack.count} verified row(s) to Vouch Audit Ledger and linked{' '}
                          {exportedPack.customer} on the Ripple Graph.
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          className="v-btn v-btn--success"
                          onClick={() => {
                            const blob = new Blob([exportedPack.csv], {
                              type: 'text/csv;charset=utf-8;',
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `${exportedPack.customer.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-verified-questionnaire.csv`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                          }}
                        >
                          Download .CSV
                        </button>
                        <button
                          className="v-btn"
                          onClick={() => {
                            void navigator.clipboard?.writeText(exportedPack.markdown);
                            setBanner({
                              type: 'info',
                              text: 'Copied verified Markdown questionnaire response to clipboard.',
                            });
                          }}
                        >
                          Copy Markdown
                        </button>
                        <button
                          className="v-btn v-btn--primary"
                          onClick={() => setActiveTab('graph')}
                        >
                          View on Ripple Graph →
                        </button>
                      </div>
                    </div>
                  )}
                  <table className="v-table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th>Verdict</th>
                        <th>Score</th>
                        <th>Approved Answer / Block Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matchedRows.map((row, idx) => (
                        <tr key={idx}>
                          <td>
                            <strong>{row.rawQuestion}</strong>
                            {row.canonicalQuestion && (
                              <div style={{ fontSize: 11, color: 'var(--v-text-subtlest)' }}>
                                Matched: {row.canonicalQuestion}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className={verdictPillClass(row.verdict)}>
                              {row.usable ? 'VERIFIED' : `BLOCKED (${row.verdict})`}
                            </span>
                          </td>
                          <td>{(row.score * 100).toFixed(0)}%</td>
                          <td>
                            {row.usable ? (
                              <span>{row.answerText}</span>
                            ) : (
                              <span style={{ color: 'var(--v-danger-text)', fontWeight: 600 }}>
                                {row.blockReason}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}

          {/* TAB 3: Auto-Bind Scanner */}
          {activeTab === 'autobind' && (
            <div className="v-card">
              <div className="v-card-title">
                <span>1-Click Auto-Bind Scanner (Zero Manual Curation)</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="v-btn v-btn--primary"
                    onClick={handleScanAutoBind}
                    disabled={Boolean(busyMsg)}
                  >
                    Scan Jira Issues &amp; Policy Sections
                  </button>
                  {autoSuggestions.length > 0 && (
                    <button
                      className="v-btn v-btn--success"
                      onClick={handleApplyAutoBind}
                      disabled={Boolean(busyMsg) || selectedSugIds.size === 0}
                    >
                      Bind Selected ({selectedSugIds.size})
                    </button>
                  )}
                </div>
              </div>
              <p style={{ color: 'var(--v-text-subtle)', marginTop: 0 }}>
                Automatically scans Jira issues in your project and Policy Spec headings to discover missing
                evidence links between customer promises and live engineering controls.
              </p>
              {recentlyBound.length > 0 && (
                <div className="v-card" style={{ marginBottom: 12, borderColor: 'var(--v-success-bold)' }}>
                  <div className="v-banner v-banner--success" style={{ marginBottom: 10 }}>
                    <span>
                      <strong>Successfully Bound {recentlyBound.length} New Evidence Link(s):</strong>{' '}
                      All bound attestations were re-evaluated against live Jira &amp; Policy Spec state.
                    </span>
                    <button
                      className="v-btn v-btn--primary"
                      onClick={() => setActiveTab('graph')}
                    >
                      View Updated Ripple Graph →
                    </button>
                  </div>
                  <table className="v-table">
                    <thead>
                      <tr>
                        <th>Attestation</th>
                        <th>Newly Bound Evidence</th>
                        <th>Match Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentlyBound.map((b) => (
                        <tr key={`bound-${b.id}`}>
                          <td>{b.attestationQuestion}</td>
                          <td>
                            <span className="v-pill v-pill--success">{b.kind}</span> {b.targetLabel}
                          </td>
                          <td>{b.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {autoSuggestions.length === 0 ? (
                recentlyBound.length === 0 ? (
                  <div style={{ color: 'var(--v-text-subtlest)', padding: '16px 0' }}>
                    Click <strong>Scan Jira Issues &amp; Policy Sections</strong> to discover unbound evidence links.
                  </div>
                ) : null
              ) : (
                <table className="v-table">
                  <thead>
                    <tr>
                      <th>Bind</th>
                      <th>Attestation</th>
                      <th>Candidate Evidence</th>
                      <th>Confidence</th>
                      <th>Match Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {autoSuggestions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedSugIds.has(s.id)}
                            onChange={(e) => {
                              const next = new Set(selectedSugIds);
                              if (e.target.checked) next.add(s.id);
                              else next.delete(s.id);
                              setSelectedSugIds(next);
                            }}
                          />
                        </td>
                        <td>{s.attestationQuestion}</td>
                        <td>
                          <span className="v-pill v-pill--info">{s.kind}</span> {s.targetLabel}
                        </td>
                        <td>{(s.confidence * 100).toFixed(0)}%</td>
                        <td>{s.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 4: Audit Ledger & MCP Setup */}
          {activeTab === 'ledger' && (
            <div className="v-grid-main">
              <div className="v-card">
                <div className="v-card-title">
                  <span>Tamper-Evident SHA-256 Attestation Ledger</span>
                  <span className={data.chainCheck.valid ? 'v-pill v-pill--success' : 'v-pill v-pill--danger'}>
                    {data.chainCheck.valid
                      ? `PASS — ${data.chainCheck.checkedCount}/${data.chainCheck.checkedCount} blocks verified`
                      : `FAIL at seq ${data.chainCheck.brokenSeq}`}
                  </span>
                </div>
                <table className="v-table">
                  <thead>
                    <tr>
                      <th>Seq</th>
                      <th>Event</th>
                      <th>Attestation</th>
                      <th>Actor</th>
                      <th>SHA-256 Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.ledger.map((row, idx) => (
                      <tr key={row.seq ?? idx}>
                        <td>#{row.seq ?? idx + 1}</td>
                        <td>
                          <strong>{row.eventType}</strong>
                        </td>
                        <td>{row.attestationId}</td>
                        <td>{row.actorName}</td>
                        <td className="v-mono">{row.entryHash.slice(0, 16)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="v-card">
                <div className="v-card-title">
                  <span>External Atlassian MCP &amp; Rovo Setup</span>
                </div>
                <ol style={{ paddingLeft: 18, margin: '6px 0 12px', color: 'var(--v-text-subtle)' }}>
                  <li>
                    Open <strong>admin.atlassian.com → Apps → Sites → [Your Site] → Connected apps → Vouch → Details → Tools</strong>.
                  </li>
                  <li>
                    Toggle <strong>&ldquo;Expose tools to MCP-compatible apps&rdquo;</strong> to <strong>Enabled</strong>.
                  </li>
                  <li>
                    Connect Claude Desktop, Cursor, or Claude Code to Vouch&apos;s Forge MCP endpoint{' '}
                    <code>https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea</code>:
                  </li>
                </ol>
                <pre
                  className="v-diff-box v-mono"
                  style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}
                >
                  {`# Claude Code / Cursor\nclaude mcp add --transport http vouch-trust-mcp https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea\n\n# Claude Desktop (mcp-remote bridge)\nnpx -y mcp-remote@0.1.38 https://mcp.atlassian.com/forge/54775b22-b77a-49f2-995e-8ba2f4585cea`}
                </pre>
                <div style={{ fontSize: 11, fontWeight: 700, marginTop: 12, marginBottom: 4 }}>
                  External Agent SKILL.md (for Claude Desktop / Cursor)
                </div>
                <pre
                  className="v-diff-box v-mono"
                  style={{ overflowX: 'auto', whiteSpace: 'pre-wrap' }}
                >
                  {EXTERNAL_SKILL_SNIPPET}
                </pre>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

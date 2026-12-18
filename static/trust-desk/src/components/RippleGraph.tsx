import React, { useMemo } from 'react';
import type {
  Attestation,
  EvidenceBinding,
  Questionnaire,
  QuestionnaireItem,
  Verdict,
} from '../types';

interface Props {
  attestations: Attestation[];
  bindings: EvidenceBinding[];
  questionnaires: Questionnaire[];
  questionnaireItems: QuestionnaireItem[];
  selectedAttestationId: string | null;
  onSelectAttestation: (id: string) => void;
}

function verdictColor(verdict: Verdict): {
  stroke: string;
  fill: string;
  text: string;
  badge: string;
} {
  switch (verdict) {
    case 'VERIFIED':
      return {
        stroke: '#1f845a',
        fill: 'var(--v-success-bg)',
        text: 'var(--v-success-text)',
        badge: '#1f845a',
      };
    case 'AGING':
      return {
        stroke: '#e2b203',
        fill: 'var(--v-warning-bg)',
        text: 'var(--v-warning-text)',
        badge: '#cf9f02',
      };
    case 'ORPHANED':
      return {
        stroke: '#6e5dc6',
        fill: 'var(--v-purple-bg)',
        text: 'var(--v-purple-text)',
        badge: '#6e5dc6',
      };
    case 'DRIFTED':
    case 'INVALIDATED':
      return {
        stroke: '#c9372c',
        fill: 'var(--v-danger-bg)',
        text: 'var(--v-danger-text)',
        badge: '#c9372c',
      };
  }
}

export const RippleGraph: React.FC<Props> = ({
  attestations,
  bindings,
  questionnaires,
  questionnaireItems,
  selectedAttestationId,
  onSelectAttestation,
}) => {
  const layout = useMemo(() => {
    // Deduplicate evidence nodes on left by targetRef
    const evMap = new Map<
      string,
      {
        key: string;
        kind: string;
        label: string;
        targetRef: string;
        verdict: Verdict;
        attestationIds: string[];
      }
    >();

    for (const b of bindings) {
      const k = `${b.kind}:${b.targetRef}`;
      const existing = evMap.get(k);
      if (!existing) {
        evMap.set(k, {
          key: k,
          kind: b.kind,
          label: b.targetLabel,
          targetRef: b.targetRef,
          verdict: b.verdict,
          attestationIds: [b.attestationId],
        });
      } else {
        if (!existing.attestationIds.includes(b.attestationId)) {
          existing.attestationIds.push(b.attestationId);
        }
        if (b.verdict !== 'VERIFIED') {
          existing.verdict = b.verdict;
        }
      }
    }

    const evNodes = Array.from(evMap.values()).slice(0, 12);
    const attNodes = attestations.slice(0, 10);
    const custNodes = questionnaires.map((q) => {
      const linkedAttIds = Array.from(
        new Set(
          questionnaireItems
            .filter((qi) => qi.questionnaireId === q.id)
            .map((qi) => qi.attestationId)
        )
      );
      const isExposed = linkedAttIds.some((aid) => {
        const att = attestations.find((a) => a.id === aid);
        return att && att.verdict !== 'VERIFIED';
      });
      return {
        ...q,
        linkedAttIds,
        isExposed,
      };
    });

    const rowHeight = 64;
    const maxRows = Math.max(evNodes.length, attNodes.length, custNodes.length, 4);
    const svgHeight = Math.max(430, maxRows * rowHeight + 60);
    const svgWidth = 900;

    const distributeY = (count: number, idx: number) => {
      if (count <= 1) return svgHeight / 2;
      const topPad = 56;
      const usable = svgHeight - 90;
      return topPad + (idx * usable) / Math.max(1, count - 1);
    };

    const leftX = 20;
    const nodeW = 240;
    const nodeH = 46;
    const midX = 330;
    const rightX = 640;

    const evPos = new Map<string, { x: number; y: number }>();
    evNodes.forEach((n, idx) => {
      evPos.set(n.key, { x: leftX, y: distributeY(evNodes.length, idx) - nodeH / 2 });
    });

    const attPos = new Map<string, { x: number; y: number }>();
    attNodes.forEach((a, idx) => {
      attPos.set(a.id, { x: midX, y: distributeY(attNodes.length, idx) - nodeH / 2 });
    });

    const custPos = new Map<string, { x: number; y: number }>();
    custNodes.forEach((c, idx) => {
      custPos.set(c.id, { x: rightX, y: distributeY(custNodes.length, idx) - nodeH / 2 });
    });

    return {
      svgWidth,
      svgHeight,
      nodeW,
      nodeH,
      evNodes,
      attNodes,
      custNodes,
      evPos,
      attPos,
      custPos,
    };
  }, [attestations, bindings, questionnaires, questionnaireItems]);

  const bezier = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1) * 0.5;
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg
        viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
        style={{ width: '100%', minWidth: 740, height: 'auto', display: 'block' }}
        role="img"
        aria-label="Interactive Evidence-to-Customer ARR Ripple Graph"
      >
        {/* Column Headers */}
        <text x={20} y={22} fontSize="11" fontWeight="700" fill="var(--v-text-subtlest)">
          LIVE ATLASSIAN EVIDENCE (JIRA / SPECS / GOALS)
        </text>
        <text x={330} y={22} fontSize="11" fontWeight="700" fill="var(--v-text-subtlest)">
          ATTESTED SECURITY CLAIMS
        </text>
        <text x={640} y={22} fontSize="11" fontWeight="700" fill="var(--v-text-subtlest)">
          SIGNED CUSTOMERS &amp; ARR AT RISK
        </text>

        {/* Left -> Center Edges (Evidence -> Attestation) */}
        {layout.evNodes.map((ev) => {
          const p1 = layout.evPos.get(ev.key);
          if (!p1) return null;
          return ev.attestationIds.map((aid) => {
            const p2 = layout.attPos.get(aid);
            if (!p2) return null;
            const att = layout.attNodes.find((a) => a.id === aid);
            const broken = ev.verdict !== 'VERIFIED';
            const selected = selectedAttestationId === aid;
            const color = broken ? '#c9372c' : selected ? '#0c66e4' : '#1f845a';
            return (
              <path
                key={`e-${ev.key}-${aid}`}
                d={bezier(
                  p1.x + layout.nodeW,
                  p1.y + layout.nodeH / 2,
                  p2.x,
                  p2.y + layout.nodeH / 2
                )}
                fill="none"
                stroke={color}
                strokeWidth={broken ? 2.6 : selected ? 2.2 : 1.3}
                strokeOpacity={broken ? 0.95 : att ? 0.45 : 0.3}
                className={broken ? 'v-edge-ripple' : undefined}
              />
            );
          });
        })}

        {/* Center -> Right Edges (Attestation -> Customer) */}
        {layout.custNodes.map((cust) => {
          const p2 = layout.custPos.get(cust.id);
          if (!p2) return null;
          return cust.linkedAttIds.map((aid) => {
            const p1 = layout.attPos.get(aid);
            if (!p1) return null;
            const att = layout.attNodes.find((a) => a.id === aid);
            const broken = att ? att.verdict !== 'VERIFIED' : false;
            const selected = selectedAttestationId === aid;
            const color = broken ? '#c9372c' : selected ? '#0c66e4' : '#1f845a';
            return (
              <path
                key={`c-${aid}-${cust.id}`}
                d={bezier(
                  p1.x + layout.nodeW,
                  p1.y + layout.nodeH / 2,
                  p2.x,
                  p2.y + layout.nodeH / 2
                )}
                fill="none"
                stroke={color}
                strokeWidth={broken ? 2.6 : selected ? 2.2 : 1.25}
                strokeOpacity={broken ? 0.95 : 0.4}
                className={broken ? 'v-edge-ripple' : undefined}
              />
            );
          });
        })}

        {/* Left Nodes: Evidence */}
        {layout.evNodes.map((ev) => {
          const p = layout.evPos.get(ev.key);
          if (!p) return null;
          const colors = verdictColor(ev.verdict);
          const shortLabel =
            ev.label.length > 30 ? `${ev.label.slice(0, 29)}…` : ev.label;
          return (
            <g
              key={ev.key}
              transform={`translate(${p.x}, ${p.y})`}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                if (ev.attestationIds[0]) onSelectAttestation(ev.attestationIds[0]);
              }}
            >
              <rect
                width={layout.nodeW}
                height={layout.nodeH}
                rx={8}
                fill={colors.fill}
                stroke={colors.stroke}
                strokeWidth={1.6}
              />
              <text x={10} y={17} fontSize="10" fontWeight="700" fill={colors.text}>
                {ev.kind} • {ev.verdict}
              </text>
              <text x={10} y={34} fontSize="11.5" fontWeight="600" fill="var(--v-text)">
                {shortLabel}
              </text>
            </g>
          );
        })}

        {/* Center Nodes: Attested Security Claims */}
        {layout.attNodes.map((att) => {
          const p = layout.attPos.get(att.id);
          if (!p) return null;
          const colors = verdictColor(att.verdict);
          const isSelected = selectedAttestationId === att.id;
          const shortQ =
            att.canonicalQuestion.length > 31
              ? `${att.canonicalQuestion.slice(0, 30)}…`
              : att.canonicalQuestion;
          return (
            <g
              key={att.id}
              transform={`translate(${p.x}, ${p.y})`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectAttestation(att.id)}
            >
              <rect
                width={layout.nodeW}
                height={layout.nodeH}
                rx={8}
                fill={colors.fill}
                stroke={isSelected ? '#0c66e4' : colors.stroke}
                strokeWidth={isSelected ? 2.8 : 1.7}
              />
              <text x={10} y={17} fontSize="10" fontWeight="800" fill={colors.text}>
                {att.domain.toUpperCase()} • {att.verdict}
              </text>
              <text x={10} y={34} fontSize="11.5" fontWeight="600" fill="var(--v-text)">
                {shortQ}
              </text>
            </g>
          );
        })}

        {/* Right Nodes: Signed Customers */}
        {layout.custNodes.map((cust) => {
          const p = layout.custPos.get(cust.id);
          if (!p) return null;
          const border = cust.isExposed ? '#c9372c' : '#1f845a';
          const fill = cust.isExposed ? 'var(--v-danger-bg)' : 'var(--v-success-bg)';
          const txt = cust.isExposed ? 'var(--v-danger-text)' : 'var(--v-success-text)';
          return (
            <g
              key={cust.id}
              transform={`translate(${p.x}, ${p.y})`}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                const brokenAttId = cust.linkedAttIds.find((aid) => {
                  const a = layout.attNodes.find((x) => x.id === aid);
                  return a && a.verdict !== 'VERIFIED';
                });
                const target = brokenAttId ?? cust.linkedAttIds[0];
                if (target) onSelectAttestation(target);
              }}
            >
              <rect
                width={layout.nodeW}
                height={layout.nodeH}
                rx={8}
                fill={fill}
                stroke={border}
                strokeWidth={cust.isExposed ? 2.2 : 1.5}
              />
              <text x={10} y={17} fontSize="10" fontWeight="800" fill={txt}>
                {cust.isExposed ? 'EXPOSED PROMISE' : 'ALL PROMISES VERIFIED'} • $
                {(cust.arrUsd / 1000).toFixed(0)}k ARR
              </text>
              <text x={10} y={34} fontSize="12" fontWeight="700" fill="var(--v-text)">
                {cust.customer} ({cust.linkedAttIds.length} claims)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

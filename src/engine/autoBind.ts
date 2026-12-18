import type {
  Attestation,
  AutoBindSuggestion,
  EvidenceBinding,
  PolicySpec,
} from '../types';
import { tokenizeWithSynonyms } from './matcher';

export interface JiraCandidateIssue {
  key: string;
  summary: string;
  statusCategory: string;
  labels: string[];
}

/**
 * Deterministic 1-Click Auto-Bind Scanner:
 * Scans Jira issues and Policy Spec sections to suggest missing evidence bindings
 * without manual spreadsheet curation.
 */
export function scanAutoBindSuggestions(
  attestations: Attestation[],
  existingBindings: EvidenceBinding[],
  jiraIssues: JiraCandidateIssue[],
  specs: PolicySpec[]
): AutoBindSuggestion[] {
  const boundKeys = new Set(
    existingBindings.map((b) => `${b.attestationId}::${b.kind}::${b.targetRef.toLowerCase()}`)
  );
  const suggestions: AutoBindSuggestion[] = [];

  for (const att of attestations) {
    const attTokens = new Set(
      tokenizeWithSynonyms(`${att.domain} ${att.canonicalQuestion} ${att.answerText}`)
    );

    // 1. Scan Jira issues
    for (const issue of jiraIssues) {
      const issueTokens = new Set(
        tokenizeWithSynonyms(`${issue.summary} ${issue.labels.join(' ')}`)
      );
      const overlap = Array.from(attTokens).filter((t) => issueTokens.has(t));
      if (overlap.length < 2) continue;

      const confidence = Number(
        Math.min(0.96, 0.45 + overlap.length * 0.12).toFixed(2)
      );
      const alreadyBound = boundKeys.has(
        `${att.id}::JIRA_STATE::${issue.key.toLowerCase()}`
      );
      suggestions.push({
        id: `sug-jira-${att.id}-${issue.key}`,
        attestationId: att.id,
        attestationQuestion: att.canonicalQuestion,
        kind: 'JIRA_STATE',
        targetRef: issue.key,
        targetLabel: `${issue.key}: ${issue.summary}`,
        confidence,
        reason: `Matched ${overlap.length} security keyword(s): ${overlap.slice(0, 4).join(', ')}`,
        alreadyBound,
      });
    }

    // 2. Scan Policy Spec Sections
    for (const spec of specs) {
      for (const sec of spec.sections) {
        const secTokens = new Set(
          tokenizeWithSynonyms(`${spec.title} ${spec.domain} ${sec.heading} ${sec.normalizedText}`)
        );
        const overlap = Array.from(attTokens).filter((t) => secTokens.has(t));
        if (overlap.length < 2) continue;

        const targetRef = `${spec.specId}#${sec.slug}`;
        const confidence = Number(
          Math.min(0.98, 0.48 + overlap.length * 0.12).toFixed(2)
        );
        const alreadyBound = boundKeys.has(
          `${att.id}::SPEC_SECTION::${targetRef.toLowerCase()}`
        );
        suggestions.push({
          id: `sug-spec-${att.id}-${spec.specId}-${sec.slug}`,
          attestationId: att.id,
          attestationQuestion: att.canonicalQuestion,
          kind: 'SPEC_SECTION',
          targetRef,
          targetLabel: `${spec.title} § ${sec.heading}`,
          confidence,
          reason: `Section "${sec.heading}" shares ${overlap.length} keyword(s): ${overlap.slice(0, 4).join(', ')}`,
          alreadyBound,
        });
      }
    }
  }

  return suggestions
    .filter((s) => !s.alreadyBound)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 20);
}

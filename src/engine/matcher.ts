import type { Attestation } from '../types';

const SECURITY_SYNONYM_GROUPS: string[][] = [
  ['encryption', 'encrypted', 'aes', 'aes-256', 'cipher', 'cryptography', 'at-rest', 'storage'],
  ['tls', 'ssl', 'https', 'in-transit', 'transport', 'tls1.3'],
  ['kms', 'key', 'keys', 'rotation', 'rotate', 'cmk', 'hsm'],
  ['mfa', '2fa', 'multi-factor', 'multifactor', 'two-factor', 'totp', 'webauthn', 'fido2'],
  ['sso', 'saml', 'oidc', 'single-sign-on', 'okta', 'identity'],
  ['soc2', 'soc-2', 'iso27001', 'iso-27001', 'audit', 'attestation', 'compliance'],
  ['pentest', 'pen-test', 'penetration', 'vulnerability', 'dast', 'sast'],
  ['incident', 'breach', 'notification', 'notify', 'ir', 'siem', 'response'],
  ['backup', 'backups', 'recovery', 'rto', 'rpo', 'disaster', 'dr', 'failover', 'bcdr'],
  ['gdpr', 'pii', 'privacy', 'residency', 'eu', 'europe', 'subprocessor', 'subprocessors', 'dpa'],
  ['rbac', 'least-privilege', 'access', 'permissions', 'privileged', 'admin'],
  ['logging', 'audit-log', 'logs', 'monitoring', 'retention'],
];

const SYNONYM_MAP = new Map<string, string>();
for (const group of SECURITY_SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const term of group) {
    SYNONYM_MAP.set(term, canonical);
  }
}

const STOPWORDS = new Set([
  'the',
  'is',
  'are',
  'do',
  'does',
  'you',
  'your',
  'for',
  'and',
  'or',
  'to',
  'of',
  'in',
  'with',
  'how',
  'what',
  'when',
  'have',
  'has',
  'can',
  'we',
  'all',
  'any',
  'be',
  'a',
  'an',
  'on',
  'at',
]);

export function tokenizeWithSynonyms(text: string): string[] {
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9.\-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  const expanded: string[] = [];
  for (const tok of rawTokens) {
    expanded.push(tok);
    const canon = SYNONYM_MAP.get(tok);
    if (canon && canon !== tok) {
      expanded.push(canon);
    }
  }
  return expanded;
}

export interface MatchResult {
  attestation: Attestation;
  score: number;
  matchedTerms: string[];
}

/**
 * Deterministic BM25 + security synonym matcher (works 100% with Rovo off).
 */
export function matchSecurityQuestions(
  query: string,
  attestations: Attestation[],
  topK = 3
): MatchResult[] {
  if (!query.trim() || attestations.length === 0) return [];

  const qTokens = Array.from(new Set(tokenizeWithSynonyms(query)));
  if (qTokens.length === 0) return [];

  const docs = attestations.map((att) => {
    const fullText = `${att.domain} ${att.canonicalQuestion} ${att.answerText} ${att.frameworkRefs}`;
    const tokens = tokenizeWithSynonyms(fullText);
    const tf = new Map<string, number>();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }
    return { att, tokens, tf, len: tokens.length };
  });

  const avgdl = docs.reduce((acc, d) => acc + d.len, 0) / docs.length || 1;
  const N = docs.length;
  const df = new Map<string, number>();

  for (const t of qTokens) {
    let count = 0;
    for (const d of docs) {
      if (d.tf.has(t)) count++;
    }
    df.set(t, count);
  }

  const k1 = 1.5;
  const b = 0.75;

  const scored = docs.map((d) => {
    let rawScore = 0;
    const matchedTerms: string[] = [];

    for (const t of qTokens) {
      const freq = d.tf.get(t) ?? 0;
      if (freq === 0) continue;
      matchedTerms.push(t);
      const docFreq = df.get(t) ?? 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
      const denom = freq + k1 * (1 - b + (b * d.len) / avgdl);
      rawScore += idf * ((freq * (k1 + 1)) / denom);
    }

    return {
      attestation: d.att,
      rawScore,
      matchedTerms,
    };
  });

  const maxRaw = Math.max(...scored.map((s) => s.rawScore), 0.0001);

  return scored
    .filter((s) => s.rawScore > 0)
    .sort((a, bSort) => bSort.rawScore - a.rawScore)
    .slice(0, topK)
    .map((s) => {
      const overlapRatio = Math.min(1, s.matchedTerms.length / Math.max(1, qTokens.length * 0.6));
      const normalized = Number(
        Math.min(0.99, (s.rawScore / maxRaw) * 0.65 + overlapRatio * 0.34).toFixed(3)
      );
      return {
        attestation: s.attestation,
        score: normalized,
        matchedTerms: s.matchedTerms,
      };
    });
}

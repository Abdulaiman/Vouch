import { createHash } from 'node:crypto';
import type { ClauseDiff, SpecSection } from '../types';

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function slugifyHeading(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Strips Confluence XHTML macros, HTML tags, entities, and extra whitespace
 * so purely cosmetic formatting changes do not trigger false drift positives.
 */
export function normalizeClauseText(raw: string): string {
  return raw
    .replace(/<ac:structured-macro[^>]*>[\s\S]*?<\/ac:structured-macro>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[*_`>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLineForDisplay(line: string): string {
  return line
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a Markdown policy document into deterministic heading-scoped sections.
 */
export function parseMarkdownSections(markdown: string): SpecSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: SpecSection[] = [];
  let currentHeading = 'Overview';
  let buffer: string[] = [];

  const flush = () => {
    const rawText = buffer.join('\n').trim();
    if (!rawText && sections.length === 0 && currentHeading === 'Overview') {
      return;
    }
    const normalizedText = normalizeClauseText(rawText);
    sections.push({
      heading: currentHeading,
      slug: slugifyHeading(currentHeading),
      rawText,
      normalizedText,
      sha256: sha256Hex(normalizedText),
    });
  };

  for (const line of lines) {
    const headingMatch = /^#{1,4}\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[1];
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  flush();

  return sections;
}

/**
 * Parses Confluence XHTML storage format into heading-scoped sections.
 */
export function parseConfluenceSections(xhtml: string): SpecSection[] {
  const headingRegex = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const matches: Array<{ index: number; end: number; heading: string }> = [];
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(xhtml)) !== null) {
    matches.push({
      index: match.index,
      end: match.index + match[0].length,
      heading: normalizeClauseText(match[2]),
    });
  }

  if (matches.length === 0) {
    const normalizedText = normalizeClauseText(xhtml);
    return [
      {
        heading: 'Document',
        slug: 'document',
        rawText: xhtml,
        normalizedText,
        sha256: sha256Hex(normalizedText),
      },
    ];
  }

  const sections: SpecSection[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].end;
    const end = i + 1 < matches.length ? matches[i + 1].index : xhtml.length;
    const rawHtml = xhtml.slice(start, end);
    const rawText = rawHtml
      .replace(/<\/(p|li|tr|div)>/gi, '\n')
      .split('\n')
      .map(cleanLineForDisplay)
      .filter(Boolean)
      .join('\n');
    const normalizedText = normalizeClauseText(rawHtml);
    sections.push({
      heading: matches[i].heading,
      slug: slugifyHeading(matches[i].heading),
      rawText,
      normalizedText,
      sha256: sha256Hex(normalizedText),
    });
  }

  return sections;
}

export function findSectionBySlugOrHeading(
  sections: SpecSection[],
  headingOrSlug: string
): SpecSection | undefined {
  const targetSlug = slugifyHeading(headingOrSlug);
  return (
    sections.find((s) => s.slug === targetSlug) ??
    sections.find((s) => s.heading.toLowerCase() === headingOrSlug.toLowerCase()) ??
    sections.find((s) => s.slug.includes(targetSlug) || targetSlug.includes(s.slug))
  );
}

/**
 * Produces a deterministic line/sentence clause diff for the UI drawer.
 */
export function computeClauseDiff(pinnedText: string, liveText: string): ClauseDiff {
  const normPinned = normalizeClauseText(pinnedText);
  const normLive = normalizeClauseText(liveText);

  const splitSentences = (txt: string): string[] =>
    txt
      .split(/\r?\n|(?<=[.!?])\s+/)
      .map((l) => cleanLineForDisplay(l))
      .filter(Boolean);

  const pinnedLines = splitSentences(pinnedText);
  const liveLines = splitSentences(liveText);

  if (normPinned === normLive) {
    return {
      changed: false,
      pinnedLines,
      liveLines,
      removed: [],
      added: [],
    };
  }

  const pinnedNormSet = new Set(pinnedLines.map((l) => normalizeClauseText(l)));
  const liveNormSet = new Set(liveLines.map((l) => normalizeClauseText(l)));

  const removed = pinnedLines.filter((l) => !liveNormSet.has(normalizeClauseText(l)));
  const added = liveLines.filter((l) => !pinnedNormSet.has(normalizeClauseText(l)));

  return {
    changed: true,
    pinnedLines,
    liveLines,
    removed,
    added,
  };
}

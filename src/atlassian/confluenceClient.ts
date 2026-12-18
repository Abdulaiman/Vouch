import api, { route } from '@forge/api';

export interface ConfluenceSpaceSummary {
  id: string;
  key: string;
  name: string;
}

export interface ConfluencePageData {
  id: string;
  title: string;
  versionNumber: number;
  ownerId: string | null;
  storageValue: string;
}

export async function probeConfluence(): Promise<{
  available: boolean;
  spaces: ConfluenceSpaceSummary[];
}> {
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/spaces?limit=15`);
    if (!res.ok) {
      return { available: false, spaces: [] };
    }
    const data = (await res.json()) as {
      results?: Array<{ id: string; key: string; name: string }>;
    };
    const spaces = (data.results ?? []).map((s) => ({
      id: String(s.id),
      key: s.key,
      name: s.name,
    }));
    return { available: true, spaces };
  } catch {
    return { available: false, spaces: [] };
  }
}

export async function getConfluencePage(
  pageId: string
): Promise<ConfluencePageData | null> {
  try {
    const res = await api
      .asUser()
      .requestConfluence(
        route`/wiki/api/v2/pages/${pageId}?body-format=storage`
      );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id: string;
      title: string;
      ownerId?: string;
      version?: { number?: number };
      body?: { storage?: { value?: string } };
    };
    return {
      id: String(data.id),
      title: data.title,
      versionNumber: data.version?.number ?? 1,
      ownerId: data.ownerId ?? null,
      storageValue: data.body?.storage?.value ?? '',
    };
  } catch {
    return null;
  }
}

export function markdownToSimpleConfluenceStorage(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const htmlParts: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const h = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (h) {
      const level = Math.min(4, h[1].length);
      htmlParts.push(`<h${level}>${escapeHtml(h[2])}</h${level}>`);
    } else {
      htmlParts.push(`<p>${escapeHtml(trimmed)}</p>`);
    }
  }
  return htmlParts.join('');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function createConfluencePage(params: {
  spaceId: string;
  title: string;
  storageHtml: string;
}): Promise<{ id: string; versionNumber: number } | null> {
  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaceId: params.spaceId,
        status: 'current',
        title: params.title,
        body: {
          representation: 'storage',
          value: params.storageHtml,
        },
      }),
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as {
      id: string;
      version?: { number?: number };
    };
    return {
      id: String(data.id),
      versionNumber: data.version?.number ?? 1,
    };
  } catch {
    return null;
  }
}

export async function updateConfluencePage(params: {
  pageId: string;
  title: string;
  storageHtml: string;
  nextVersion: number;
}): Promise<number | null> {
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/pages/${params.pageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: params.pageId,
          status: 'current',
          title: params.title,
          body: {
            representation: 'storage',
            value: params.storageHtml,
          },
          version: {
            number: params.nextVersion,
            message: 'Updated via Vouch Security Trust Desk',
          },
        }),
      });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: { number?: number } };
    return data.version?.number ?? params.nextVersion;
  } catch {
    return null;
  }
}

export async function deleteConfluencePage(pageId: string): Promise<boolean> {
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
        method: 'DELETE',
      });
    return res.ok;
  } catch {
    return false;
  }
}

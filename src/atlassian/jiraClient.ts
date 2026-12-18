import api, { route } from '@forge/api';

export interface JiraProjectSummary {
  id: string;
  key: string;
  name: string;
  style?: string;
}

export interface JiraIssueDetails {
  id: string;
  key: string;
  summary: string;
  statusName: string;
  statusCategory: string; // 'To Do' | 'In Progress' | 'Done'
  labels: string[];
  assigneeAccountId: string | null;
  assigneeDisplayName: string | null;
  subtaskKeys: string[];
  linkedIssueKeys: string[];
}

export interface JiraUserSummary {
  accountId: string;
  displayName: string;
  active: boolean;
}

export function makeAdfText(paragraphs: string[]) {
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
}

export async function getCurrentUser(): Promise<JiraUserSummary> {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  if (!res.ok) {
    throw new Error(`Failed to fetch current Jira user (${res.status})`);
  }
  const data = (await res.json()) as {
    accountId: string;
    displayName: string;
    active?: boolean;
  };
  return {
    accountId: data.accountId,
    displayName: data.displayName || 'Atlassian User',
    active: data.active ?? true,
  };
}

export async function listJiraProjects(): Promise<JiraProjectSummary[]> {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/search?maxResults=25`);
  if (!res.ok) {
    return [];
  }
  const data = (await res.json()) as {
    values?: Array<{ id: string; key: string; name: string; style?: string }>;
  };
  return (data.values ?? []).map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    style: p.style,
  }));
}

export async function getDefaultIssueTypeName(projectKey: string): Promise<string> {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/${projectKey}`);
    if (!res.ok) return 'Task';
    const data = (await res.json()) as {
      issueTypes?: Array<{ name: string; subtask?: boolean }>;
    };
    const nonSubtasks = (data.issueTypes ?? []).filter((t) => !t.subtask);
    const preferred =
      nonSubtasks.find((t) => t.name.toLowerCase() === 'task') ??
      nonSubtasks.find((t) => t.name.toLowerCase() === 'story') ??
      nonSubtasks[0];
    return preferred?.name ?? 'Task';
  } catch {
    return 'Task';
  }
}

export async function createJiraIssue(params: {
  projectKey: string;
  issueTypeName: string;
  summary: string;
  descriptionParagraphs: string[];
  labels: string[];
  assigneeAccountId?: string;
}): Promise<{ id: string; key: string }> {
  const fields: Record<string, unknown> = {
    project: { key: params.projectKey },
    summary: params.summary,
    issuetype: { name: params.issueTypeName },
    description: makeAdfText(params.descriptionParagraphs),
    labels: params.labels,
  };
  if (params.assigneeAccountId) {
    fields.assignee = { accountId: params.assigneeAccountId };
  }

  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(`Jira create issue failed (${res.status}): ${bodyText}`);
  }
  const data = (await res.json()) as { id: string; key: string };
  return { id: data.id, key: data.key };
}

export async function transitionIssueToCategory(
  issueKey: string,
  targetCategoryKey: 'done' | 'indeterminate' | 'new'
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
    }
    try {
      const res = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        transitions?: Array<{
          id: string;
          name: string;
          to?: { statusCategory?: { key?: string; name?: string } };
        }>;
      };
      const list = data.transitions ?? [];
      const match = list.find(
        (t) =>
          t.to?.statusCategory?.key?.toLowerCase() === targetCategoryKey ||
          (targetCategoryKey === 'done' &&
            t.to?.statusCategory?.name?.toLowerCase() === 'done')
      );

      if (!match) {
        if (targetCategoryKey === 'done') {
          const current = await getJiraIssue(issueKey);
          if (current?.statusCategory.toLowerCase() === 'done') {
            return true;
          }
          // Step through an intermediate status on multi-step workflows (e.g. To Do -> In Progress -> Done)
          const stepThrough = list.find(
            (t) => t.to?.statusCategory?.key?.toLowerCase() === 'indeterminate'
          );
          if (stepThrough) {
            await api
              .asUser()
              .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transition: { id: stepThrough.id } }),
              });
          }
        }
        continue;
      }

      const postRes = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transition: { id: match.id } }),
        });
      if (postRes.ok) {
        return true;
      }
    } catch {
      // Retry on transient Jira REST or eventual-consistency errors
    }
  }
  return false;
}

export async function reopenIssue(issueKey: string): Promise<{
  transitioned: boolean;
  toStatusName: string | null;
}> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    try {
      const res = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
      if (!res.ok) continue;
      const data = (await res.json()) as {
        transitions?: Array<{
          id: string;
          name: string;
          to?: { name?: string; statusCategory?: { key?: string } };
        }>;
      };
      const list = data.transitions ?? [];
      const match =
        list.find((t) => t.to?.statusCategory?.key?.toLowerCase() === 'indeterminate') ??
        list.find((t) => t.to?.statusCategory?.key?.toLowerCase() === 'new') ??
        list.find((t) => t.to?.statusCategory?.key?.toLowerCase() !== 'done');
      if (!match) return { transitioned: false, toStatusName: null };

      const postRes = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transition: { id: match.id } }),
        });
      if (postRes.ok) {
        return {
          transitioned: true,
          toStatusName: match.to?.name ?? match.name,
        };
      }
    } catch {
      // Retry once on transient error
    }
  }
  return { transitioned: false, toStatusName: null };
}

export async function getJiraIssue(issueKey: string): Promise<JiraIssueDetails | null> {
  try {
    const res = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,status,labels,subtasks,issuelinks,assignee`
      );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id: string;
      key: string;
      fields: {
        summary?: string;
        status?: {
          name?: string;
          statusCategory?: { name?: string };
        };
        labels?: string[];
        assignee?: { accountId?: string; displayName?: string } | null;
        subtasks?: Array<{ key: string }>;
        issuelinks?: Array<{
          inwardIssue?: { key: string };
          outwardIssue?: { key: string };
        }>;
      };
    };

    const linked: string[] = [];
    for (const l of data.fields.issuelinks ?? []) {
      if (l.inwardIssue?.key) linked.push(l.inwardIssue.key);
      if (l.outwardIssue?.key) linked.push(l.outwardIssue.key);
    }

    return {
      id: data.id,
      key: data.key,
      summary: data.fields.summary ?? data.key,
      statusName: data.fields.status?.name ?? 'Unknown',
      statusCategory: data.fields.status?.statusCategory?.name ?? 'To Do',
      labels: data.fields.labels ?? [],
      assigneeAccountId: data.fields.assignee?.accountId ?? null,
      assigneeDisplayName: data.fields.assignee?.displayName ?? null,
      subtaskKeys: (data.fields.subtasks ?? []).map((s) => s.key),
      linkedIssueKeys: linked,
    };
  } catch {
    return null;
  }
}

export async function searchJiraByJql(
  jql: string,
  maxResults = 25
): Promise<JiraIssueDetails[]> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        maxResults,
        fields: ['summary', 'status', 'labels', 'assignee', 'subtasks', 'issuelinks'],
      }),
    });

    if (!res.ok) {
      return [];
    }

    const data = (await res.json()) as {
      issues?: Array<{
        id: string;
        key: string;
        fields?: {
          summary?: string;
          status?: { name?: string; statusCategory?: { name?: string } };
          labels?: string[];
          assignee?: { accountId?: string; displayName?: string } | null;
          subtasks?: Array<{ key: string }>;
          issuelinks?: Array<{
            inwardIssue?: { key: string };
            outwardIssue?: { key: string };
          }>;
        };
      }>;
    };

    return (data.issues ?? []).map((item) => {
      const linked: string[] = [];
      for (const l of item.fields?.issuelinks ?? []) {
        if (l.inwardIssue?.key) linked.push(l.inwardIssue.key);
        if (l.outwardIssue?.key) linked.push(l.outwardIssue.key);
      }
      return {
        id: item.id,
        key: item.key,
        summary: item.fields?.summary ?? item.key,
        statusName: item.fields?.status?.name ?? 'Unknown',
        statusCategory: item.fields?.status?.statusCategory?.name ?? 'To Do',
        labels: item.fields?.labels ?? [],
        assigneeAccountId: item.fields?.assignee?.accountId ?? null,
        assigneeDisplayName: item.fields?.assignee?.displayName ?? null,
        subtaskKeys: (item.fields?.subtasks ?? []).map((s) => s.key),
        linkedIssueKeys: linked,
      };
    });
  } catch {
    return [];
  }
}

export async function addJiraComment(
  issueKey: string,
  paragraphs: string[]
): Promise<boolean> {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: makeAdfText(paragraphs) }),
      });
    return res.ok;
  } catch {
    return false;
  }
}

export async function addJiraLabel(issueKey: string, label: string): Promise<boolean> {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ update: { labels: [{ add: label }] } }),
      });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteJiraIssue(issueKey: string): Promise<boolean> {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'DELETE',
      });
    return res.ok;
  } catch {
    return false;
  }
}

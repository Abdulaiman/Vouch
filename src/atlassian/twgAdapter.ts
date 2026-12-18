import api from '@forge/api';
import type { GraphSourceMode } from '../types';
import { getConfluencePage } from './confluenceClient';
import { getJiraIssue } from './jiraClient';

export interface TwgIssueContext {
  sourceMode: GraphSourceMode;
  reopenedChildKeys: string[];
  goals: Array<{ id: string; name: string; state: string }>;
}

export interface TwgPageOwnerContext {
  sourceMode: GraphSourceMode;
  ownerAccountId: string | null;
  ownerName: string | null;
}

/**
 * Multi-hop Teamwork Graph integration (`jiraWorkItemGoals`, `jiraWorkItemHierarchy`,
 * `confluencePageOwners`) with automatic REST fallback when TWG is unavailable or empty.
 */
export async function fetchIssueGraphContext(
  cloudId: string,
  issueId: string,
  issueKey: string
): Promise<TwgIssueContext> {
  const workItemAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
  const query = `
    query VouchWorkItemContext($workItemAri: ID!) {
      jiraWorkItemGoals(id: $workItemAri) {
        edges {
          node {
            id
            name
            state
          }
        }
      }
      jiraWorkItemHierarchy(id: $workItemAri, kinds: [CHILD, BLOCKED_BY]) {
        edges {
          node {
            id
            key
            summary
            status {
              name
              category
            }
          }
        }
      }
    }
  `;

  try {
    const res = await api
      .asUser()
      .requestTeamworkGraph(query, { workItemAri });

    if (res.ok) {
      const json = (await res.json()) as {
        data?: {
          jiraWorkItemGoals?: {
            edges?: Array<{ node?: { id?: string; name?: string; state?: string } }>;
          };
          jiraWorkItemHierarchy?: {
            edges?: Array<{
              node?: {
                key?: string;
                status?: { name?: string; category?: string };
              };
            }>;
          };
        };
        errors?: unknown[];
      };

      if (!json.errors?.length && json.data) {
        const goals = (json.data.jiraWorkItemGoals?.edges ?? [])
          .map((e) => e.node)
          .filter((n): n is NonNullable<typeof n> => Boolean(n?.id))
          .map((n) => ({
            id: n.id ?? '',
            name: n.name ?? 'Linked Atlassian Goal',
            state: n.state ?? 'ON_TRACK',
          }));

        const reopenedChildKeys: string[] = [];
        for (const edge of json.data.jiraWorkItemHierarchy?.edges ?? []) {
          const cat = edge.node?.status?.category?.toLowerCase() ?? '';
          if (edge.node?.key && cat && cat !== 'done') {
            reopenedChildKeys.push(edge.node.key);
          }
        }

        return {
          sourceMode: 'TEAMWORK_GRAPH_LIVE',
          reopenedChildKeys,
          goals,
        };
      }
    }
  } catch {
    // Fall through to deterministic Jira REST fallback
  }

  // Deterministic REST fallback
  const details = await getJiraIssue(issueKey);
  const reopenedChildKeys: string[] = [];
  if (details) {
    for (const childKey of details.subtaskKeys.slice(0, 5)) {
      const child = await getJiraIssue(childKey);
      if (child && child.statusCategory.toLowerCase() !== 'done') {
        reopenedChildKeys.push(child.key);
      }
    }
  }

  return {
    sourceMode: 'REST_FALLBACK',
    reopenedChildKeys,
    goals: [],
  };
}

export async function fetchPageOwnerGraphContext(
  cloudId: string,
  confluencePageId: string
): Promise<TwgPageOwnerContext> {
  const pageAri = `ari:cloud:confluence:${cloudId}:page/${confluencePageId}`;
  const query = `
    query VouchPageOwners($pageAri: ID!) {
      confluencePageOwners(id: $pageAri) {
        edges {
          node {
            accountId
            name
          }
        }
      }
    }
  `;

  try {
    const res = await api
      .asUser()
      .requestTeamworkGraph(query, { pageAri });

    if (res.ok) {
      const json = (await res.json()) as {
        data?: {
          confluencePageOwners?: {
            edges?: Array<{ node?: { accountId?: string; name?: string } }>;
          };
        };
        errors?: unknown[];
      };

      const ownerNode = json.data?.confluencePageOwners?.edges?.[0]?.node;
      if (!json.errors?.length && ownerNode?.accountId) {
        return {
          sourceMode: 'TEAMWORK_GRAPH_LIVE',
          ownerAccountId: ownerNode.accountId,
          ownerName: ownerNode.name ?? null,
        };
      }
    }
  } catch {
    // Fall through to Confluence v2 REST fallback
  }

  const page = await getConfluencePage(confluencePageId);
  return {
    sourceMode: 'REST_FALLBACK',
    ownerAccountId: page?.ownerId ?? null,
    ownerName: null,
  };
}

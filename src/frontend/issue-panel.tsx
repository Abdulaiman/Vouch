import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

interface BlastResult {
  targetRef: string;
  impactedAttestations: Array<{
    attestationId: string;
    domain: string;
    canonicalQuestion: string;
    verdict: string;
    bindingKind: string;
    directOrTransitive: 'DIRECT' | 'TRANSITIVE';
    brokenReasons?: string[];
  }>;
  exposedCustomers: Array<{
    customer: string;
    arrUsd: number;
    sentAt: number;
  }>;
  totalExposedArrUsd: number;
}

function lozengeAppearance(verdict: string): 'success' | 'removed' | 'moved' | 'new' | 'default' {
  switch (verdict) {
    case 'VERIFIED':
      return 'success';
    case 'INVALIDATED':
    case 'DRIFTED':
      return 'removed';
    case 'AGING':
      return 'moved';
    case 'ORPHANED':
      return 'new';
    default:
      return 'default';
  }
}

const IssueImpactPanel = () => {
  const context = useProductContext();
  const issueKey = (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;
  const [data, setData] = useState<BlastResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  const loadImpact = useCallback(async () => {
    if (!issueKey) return;
    setLoading(true);
    try {
      const res = (await invoke('getIssueImpact', { issueKey })) as BlastResult;
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    void loadImpact();
  }, [loadImpact]);

  const handleReverify = async () => {
    setVerifying(true);
    try {
      await invoke('reverifyAll');
      await loadImpact();
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking Vouch customer promise blast radius...</Text>
      </Inline>
    );
  }

  if (!data || data.impactedAttestations.length === 0) {
    return (
      <Stack space="space.100">
        <Text>
          No customer security attestations are bound to <Strong>{issueKey ?? 'this issue'}</Strong> yet.
        </Text>
        <Text>
          Open <Strong>Apps → Vouch Trust Desk</Strong> and run the 1-Click Auto-Bind Scanner or Demo Seeder.
        </Text>
      </Stack>
    );
  }

  const broken = data.impactedAttestations.filter((a) => a.verdict !== 'VERIFIED');

  return (
    <Stack space="space.150">
      <SectionMessage
        appearance={broken.length > 0 ? 'error' : 'success'}
        title={
          broken.length > 0
            ? `Customer Promise Alert: ${broken.length} broken attestation(s) • $${data.totalExposedArrUsd.toLocaleString()} ARR exposed`
            : `All ${data.impactedAttestations.length} bound customer promise(s) VERIFIED ($${data.totalExposedArrUsd.toLocaleString()} ARR covered)`
        }
      >
        <Text>
          {broken.length > 0
            ? `Changes to ${data.targetRef} impact ${data.exposedCustomers.map((c) => c.customer).join(', ')}.`
            : `Reopening or modifying ${data.targetRef} affects ${data.exposedCustomers.map((c) => `${c.customer} ($${(c.arrUsd / 1000).toFixed(0)}k)`).join(', ')}.`}
        </Text>
      </SectionMessage>

      <Stack space="space.100">
        {data.impactedAttestations.map((att) => (
          <Stack key={att.attestationId} space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={lozengeAppearance(att.verdict)}>{att.verdict}</Lozenge>
              <Text>
                <Strong>{att.domain}:</Strong> {att.canonicalQuestion} ({att.directOrTransitive})
              </Text>
            </Inline>
            {(att.brokenReasons ?? []).map((reason, idx) => (
              <Text key={`${att.attestationId}-r-${idx}`}>↳ {reason}</Text>
            ))}
          </Stack>
        ))}
      </Stack>

      <Inline space="space.100">
        <Button appearance="primary" onClick={handleReverify} isDisabled={verifying}>
          {verifying ? 'Re-verifying...' : 'Re-Verify Evidence Now'}
        </Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssueImpactPanel />
  </React.StrictMode>
);

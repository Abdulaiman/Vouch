import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  Lozenge,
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
  }>;
  exposedCustomers: Array<{
    customer: string;
    arrUsd: number;
  }>;
  totalExposedArrUsd: number;
}

const PageByline = () => {
  const context = useProductContext();
  const contentId = (context?.extension as { content?: { id?: string } } | undefined)?.content?.id;
  const [data, setData] = useState<BlastResult | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!contentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = (await invoke('getPageImpact', { contentId })) as BlastResult;
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [contentId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking Vouch attestations...</Text>
      </Inline>
    );
  }

  if (!data || data.impactedAttestations.length === 0) {
    return (
      <Text>
        No Vouch security attestations pinned to this page yet.
      </Text>
    );
  }

  const broken = data.impactedAttestations.filter((a) => a.verdict !== 'VERIFIED');

  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={broken.length > 0 ? 'removed' : 'success'}>
          {broken.length > 0 ? `${broken.length} DRIFTED` : 'ALL VERIFIED'}
        </Lozenge>
        <Text>
          Backs <Strong>{data.impactedAttestations.length}</Strong> customer attestation(s) across{' '}
          <Strong>{data.exposedCustomers.length}</Strong> customer(s) ($
          {data.totalExposedArrUsd.toLocaleString()} ARR).
        </Text>
      </Inline>
      {data.impactedAttestations.map((a) => (
        <Inline key={a.attestationId} space="space.100">
          <Lozenge appearance={a.verdict === 'VERIFIED' ? 'success' : 'removed'}>
            {a.verdict}
          </Lozenge>
          <Text>{a.canonicalQuestion}</Text>
        </Inline>
      ))}
      <Button onClick={load}>Refresh Vouch Status</Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <PageByline />
  </React.StrictMode>
);

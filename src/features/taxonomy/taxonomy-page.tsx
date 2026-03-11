'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Table, Td, Th } from '../../components/ui/table';
import { getEntityModel } from '../../domain/canonical-content';
import { filterEntityRecords, listEntityRecords, paginateEntityRecords } from '../../domain/entity-records';
import type { EntityListRecord } from '../../types';
import { useProject } from '../../lib/project-context';

function capabilityMessage(title: string, capability: string) {
  switch (capability) {
    case 'supported':
      return `${title} are backed by a structured source and can be read directly.`;
    case 'derived':
      return `${title} are derived from article content and should be treated as read-only.`;
    case 'limited':
      return `${title} are available in a limited mode based on arrays, JSON, or embedded values.`;
    default:
      return `${title} are not configured in the confirmed mapping.`;
  }
}

export function TaxonomyPage({ entity, title }: { entity: 'category' | 'tag'; title: string }) {
  const router = useRouter();
  const { activeProject } = useProject();
  const model = getEntityModel(activeProject, entity);
  const [rows, setRows] = useState<EntityListRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const modelCapability = model?.capability;
  const modelSourceKind = model?.source.kind;
  const modelSourceTable = model?.source.table;

  useEffect(() => {
    if (!activeProject || !model || model.capability === 'not_available' || model.source.kind === 'none') {
      setRows([]);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    listEntityRecords(activeProject, entity, 32)
      .then((next) => {
        if (!cancelled) setRows(next);
      })
      .catch((nextError) => {
        if (!cancelled) {
          setRows([]);
          setError(nextError instanceof Error ? nextError.message : `Could not load ${title.toLowerCase()}.`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject, entity, modelCapability, modelSourceKind, modelSourceTable, refreshTick, title]);

  const filteredRows = useMemo(() => filterEntityRecords(rows, query), [rows, query]);
  const paged = useMemo(() => paginateEntityRecords(filteredRows, page, pageSize), [filteredRows, page, pageSize]);

  if (!activeProject) {
    return (
      <Screen title={title}>
        <Card>Select a project from the Projects page first.</Card>
      </Screen>
    );
  }

  if (!model || model.capability === 'not_available' || model.source.kind === 'none') {
    return (
      <Screen
        title={title}
        actions={
          <Button variant="secondary" onClick={() => router.push(`/projects/${activeProject.id}/mapping`)}>
            Open Mapping
          </Button>
        }
      >
        <EmptyState
          title={`${title} are not configured`}
          message={`Confirm a ${entity} strategy on the Mapping page to enable this section.`}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title={title}
      actions={
        <>
          <Button variant="secondary" onClick={() => router.push(`/projects/${activeProject.id}/mapping`)}>
            Review Mapping
          </Button>
          <Button onClick={() => setRefreshTick((current) => current + 1)} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        </>
      }
    >
      <Card>
        <div className="text-base font-semibold text-[var(--text)]">Confirmed {entity} strategy</div>
        <div className="mt-2 text-sm text-[var(--text)] capitalize">{model.source.kind.replaceAll('_', ' ')}</div>
        <div className="mt-1 text-sm text-[var(--muted)]">{capabilityMessage(title, model.capability)}</div>
      </Card>

      <Card className="mt-4">
        <div className="grid gap-3 md:grid-cols-[1fr_140px_auto]">
          <Input
            placeholder={`Filter ${title.toLowerCase()}`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
          <Select value={String(pageSize)} onChange={(event) => {
            setPageSize(Number(event.target.value));
            setPage(1);
          }}>
            <option value="10">10 per page</option>
            <option value="25">25 per page</option>
            <option value="50">50 per page</option>
          </Select>
          <div className="text-sm text-[var(--muted)] self-center">{filteredRows.length} matches</div>
        </div>
      </Card>

      {error ? (
        <div className="mt-4">
          <EmptyState title={`Could not read ${title.toLowerCase()}`} message={error} />
        </div>
      ) : loading ? (
        <Card className="mt-4">Loading {title.toLowerCase()}...</Card>
      ) : filteredRows.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title={model.capability === 'supported' ? `No ${title.toLowerCase()} found` : `No readable ${title.toLowerCase()} found`}
            message={
              model.capability === 'supported'
                ? `The configured ${entity} source is readable, but no records were returned.`
                : `The confirmed ${entity} strategy did not produce any distinct values yet.`
            }
          />
        </div>
      ) : (
        <Card className="mt-4 overflow-hidden p-0">
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Source</Th>
                <Th>Detail</Th>
              </tr>
            </thead>
            <tbody>
              {paged.items.map((row) => (
                <tr key={row.id}>
                  <Td>{row.label}</Td>
                  <Td className="capitalize">{model.source.kind.replaceAll('_', ' ')}</Td>
                  <Td>{row.detail ?? row.rawValue ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {filteredRows.length > 0 ? (
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="text-sm text-[var(--muted)]">
            Page {paged.page} of {Math.max(1, Math.ceil(filteredRows.length / paged.pageSize))}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={!paged.hasPrevious}>
              Previous
            </Button>
            <Button variant="secondary" onClick={() => setPage((current) => current + 1)} disabled={!paged.hasNext}>
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </Screen>
  );
}

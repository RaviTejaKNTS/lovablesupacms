import type { ColumnKind, SchemaColumn, SchemaGraph, SchemaGraphColumn, SchemaGraphTable } from '../types';

function inferColumnKind(dataType: string): ColumnKind {
  const normalized = dataType.toLowerCase();
  if (normalized.includes('timestamp') || normalized.includes('date')) return 'timestamp';
  if (normalized.includes('bool')) return 'boolean';
  if (normalized.includes('uuid')) return 'uuid';
  if (normalized.includes('int') || normalized.includes('numeric')) return 'integer';
  if (normalized.includes('json')) return 'json';
  if (normalized.includes('array') || normalized.startsWith('_')) return 'array';
  if (normalized.includes('text') || normalized.includes('char')) return 'text';
  return 'unknown';
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function makeColumn(column: SchemaColumn): SchemaGraphColumn {
  return {
    name: column.column,
    dataType: column.dataType,
    kind: inferColumnKind(column.dataType),
    nullable: column.nullable,
    isPrimaryKey: column.column === 'id',
    isForeignKeyCandidate: column.column.endsWith('_id'),
  };
}

function isLikelyJunction(columns: SchemaGraphColumn[]): boolean {
  const foreignKeys = columns.filter((column) => column.isForeignKeyCandidate);
  if (foreignKeys.length < 2) return false;
  return columns.length <= 6;
}

export function buildSchemaGraph(columns: SchemaColumn[]): SchemaGraph {
  const byTable = new Map<string, SchemaColumn[]>();

  for (const column of columns) {
    const ref = `${column.schema}.${column.table}`;
    const existing = byTable.get(ref);
    if (existing) {
      existing.push(column);
    } else {
      byTable.set(ref, [column]);
    }
  }

  const tables: SchemaGraphTable[] = [...byTable.entries()]
    .map(([ref, tableColumns]) => {
      const [schema, ...nameParts] = ref.split('.');
      const name = nameParts.join('.');
      const graphColumns = tableColumns
        .map(makeColumn)
        .sort((left, right) => left.name.localeCompare(right.name));

      return {
        schema,
        name,
        ref,
        columns: graphColumns,
        relationKeyColumns: graphColumns.filter((column) => column.isForeignKeyCandidate).map((column) => column.name),
        arrayColumns: graphColumns.filter((column) => column.kind === 'array').map((column) => column.name),
        jsonColumns: graphColumns.filter((column) => column.kind === 'json').map((column) => column.name),
        likelyJunction: isLikelyJunction(graphColumns),
        namingHints: Array.from(
          new Set([
            ...tokenize(name),
            ...graphColumns.flatMap((column) => tokenize(column.name)),
          ]),
        ),
      };
    })
    .sort((left, right) => left.ref.localeCompare(right.ref));

  return { tables };
}

export function getSchemaGraphTable(graph: SchemaGraph, tableName: string) {
  return graph.tables.find((table) => table.ref === tableName || table.name === tableName) ?? null;
}

export function getSchemaGraphColumns(graph: SchemaGraph): SchemaColumn[] {
  return graph.tables.flatMap((table) =>
    table.columns.map((column) => ({
      schema: table.schema,
      table: table.name,
      column: column.name,
      dataType: column.dataType,
      nullable: column.nullable,
    })),
  );
}

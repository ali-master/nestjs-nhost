/** Inspect explicit table permissions from exported Hasura metadata. Does not evaluate filters. */
interface Metadata {
  sources: readonly {
    name: string;
    tables: readonly ({ table: unknown } & Partial<
      Record<
        | 'select_permissions'
        | 'insert_permissions'
        | 'delete_permissions'
        | 'update_permissions',
        readonly { role: string; permission: unknown }[]
      >
    >)[];
  }[];
}
export function tablePermissions(metadata: Metadata, role: string) {
  return metadata.sources.flatMap((source) =>
    source.tables.flatMap((table) =>
      (['select', 'insert', 'delete', 'update'] as const).flatMap((operation) =>
        (table[`${operation}_permissions`] ?? [])
          .filter((rule) => rule.role === role)
          .map((rule) => ({
            source: source.name,
            table: table.table,
            operation,
            permission: rule.permission,
          })),
      ),
    ),
  );
}

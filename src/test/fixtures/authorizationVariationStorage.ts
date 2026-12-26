import { readFileSync } from "node:fs";

/** Real path parser, parent traversal and metadata trigger. The reduced
 * workflow lab supplies only the commercial scope engine's decision adapter;
 * full-history replay runs that engine and its actual foreign keys too. */
export function authorizationVariationStorageNative() {
  const source = readFileSync("supabase/migrations/20290801123800_commercial_storage_access.sql", "utf8");
  return ["uuid", "bucket", "source_table", "path_sources", "decode", "reference", "references", "company", "default_bucket", "row_references", "merge_scope", "source_scope", "metadata_scope"].map(name => {
    const definition = source.match(new RegExp(`CREATE FUNCTION private\\.commercial_storage_${name}\\([\\s\\S]*?\\$\\$;`))?.[0];
    if (!definition) throw Error(`Missing native variation storage dependency: ${name}`);
    return definition;
  }).join("\n");
}

import { readdirSync } from 'node:fs';

/** Relevant current-main CRM contracts plus every unpublished forward fix.
 * POS document tables are outside this compact fixture; the CI history replay
 * separately verifies the complete historical schema with every migration.
 */
export function commercialMigrationFiles(): string[] {
  return readdirSync('supabase/migrations').filter(file => {
    const version = file.slice(0, 14);
    return file.endsWith('.sql') && (
      (version >= '20290801123100' && version <= '20290801180000' &&
        !(version >= '20290801170000' && version <= '20290801170600')) ||
      version === '20290802120000' ||
      (version >= '20290802130000' && version <= '20290802131100')
    );
  }).sort();
}

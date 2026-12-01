/** Contratto della fixture condivisa fra PGlite e il driver PostgreSQL nativo. */
interface QaDatabase {
  exec(sql: string): Promise<unknown>;
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}
export const ids: { company: string; other: string; user: string; user2: string; order: string; otherOrder: string; request: string };
export function row(extra?: Record<string, unknown>): { voce: Record<string, unknown>; misure: Record<string, unknown>[] };
export function header(extra?: Record<string, unknown>): Record<string, unknown>;
export function identity(db: QaDatabase, user?: string, company?: string): Promise<void>;
export function setup(db: QaDatabase): Promise<void>;
export function save(db: QaDatabase, options?: {
  request?: string; company?: string; order?: string;
  rows?: ReturnType<typeof row>[]; testata?: Record<string, unknown>;
  old?: string | null; version?: string | null;
}): Promise<{ id: string; riusato: boolean; righe: number; misure: number; impronta: string }>;

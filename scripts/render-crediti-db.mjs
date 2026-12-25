// Database di prova per i crediti dei render: PostgreSQL locale (WASM), nessun accesso alla produzione.
// Le funzioni sono quelle vere, prese dall'ULTIMA migrazione che le definisce: se una migrazione futura
// riportasse un corpo vecchio, queste prove se ne accorgono.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const CARTELLA = 'supabase/migrations';
export const CORREZIONE = '20300127041700_render_rimborso_solo_non_consegnati.sql';

/** `[tabella, colonna dello stato, stato consegnato, stato fallito, stato da cui si riparte]` */
export const MODULI = [
  ['render_sessions', 'status', 'completed', 'failed', 'pending'],
  ['render_bagno_sessions', 'stato', 'completato', 'errore', 'analysis_done'],
  ...['stanza', 'pavimento', 'facciata', 'persiane', 'tetto', 'pergole', 'piscine', 'technical']
    .map((m) => [`render_${m}_sessions`, 'status', 'completed', 'failed', 'pending']),
];

const migrazioni = readdirSync(CARTELLA).filter((f) => f.endsWith('.sql')).sort();
export const leggiMigrazione = (nome) => readFileSync(`${CARTELLA}/${nome}`, 'utf8');

/** Il testo dell'ultima definizione di una funzione, fino alla chiusura del corpo. */
export function ultimaDefinizione(nome, { finoA } = {}) {
  const inizio = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${nome}\\s*\\(`, 'gi');
  for (const file of [...migrazioni].reverse()) {
    if (finoA && file >= finoA) continue;
    const sql = leggiMigrazione(file);
    const punti = [...sql.matchAll(inizio)];
    if (!punti.length) continue;
    const resto = sql.slice(punti.at(-1).index);
    const apertura = resto.match(/\bAS\s+(\$\w*\$)/i);
    const corpo = apertura.index + apertura[0].length;
    const chiusura = resto.indexOf(apertura[1], corpo) + apertura[1].length;
    return { file, sql: `${resto.slice(0, chiusura)};` };
  }
  throw new Error(`Nessuna migrazione definisce ${nome}`);
}

/** `corretto: false` lascia il database com'era prima della correzione. */
export async function creaDatabase({ corretto = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    -- Come in produzione: il proprietario di tabelle e funzioni non è superutente, e il registro ha le RLS.
    CREATE ROLE proprietario BYPASSRLS; GRANT ALL ON SCHEMA public TO proprietario;
    CREATE SCHEMA private AUTHORIZATION proprietario;
    SET ROLE proprietario;
    GRANT USAGE ON SCHEMA private TO authenticated, service_role;
    CREATE TABLE render_credits(company_id uuid PRIMARY KEY, balance int, total_used int, unlimited boolean DEFAULT false, updated_at timestamptz);
    CREATE TABLE render_credit_purchases(id uuid PRIMARY KEY, company_id uuid, credits_remaining int, price_per_credit_eur numeric, status text DEFAULT 'completed', purchased_at timestamptz DEFAULT now());
    CREATE TABLE render_credit_ledger(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, delta int, balance_after int, reason text, session_id uuid, user_id uuid, revenue_eur numeric, purchase_id uuid, metadata jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
    CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, user_id uuid, type text, title text, body text, entity_type text, entity_id uuid, action_url text, is_read boolean, is_dismissed boolean);
    ALTER TABLE render_credits ENABLE ROW LEVEL SECURITY; ALTER TABLE render_credit_ledger ENABLE ROW LEVEL SECURITY;
    ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION user_can_access_company(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.authorized', true) IS DISTINCT FROM 'no' $$;
  `);
  for (const [tabella, stato] of MODULI) {
    await db.exec(`CREATE TABLE ${tabella}(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, ${stato} text NOT NULL DEFAULT 'pending',
      processing_started_at timestamptz, processing_completed_at timestamptz, error_message text,
      created_by uuid, created_at timestamptz DEFAULT now());
      GRANT SELECT, UPDATE ON ${tabella} TO authenticated;`);
  }
  const finoA = corretto ? undefined : CORREZIONE;
  for (const nome of ['deduct_render_credit_v3', 'claim_render_session', 'claim_render_bagno_session',
    'claim_render_vertical_session', 'claim_render_stanza_lavoro', 'addebita_render_stanza_lavoro',
    'termina_render_stanza_lavoro', 'release_render_session', 'refund_render_credit_v1']) {
    await db.exec(ultimaDefinizione(nome, { finoA }).sql);
  }
  if (corretto) {
    // Due volte: la migrazione deve essere ripetibile.
    await db.exec(leggiMigrazione(CORREZIONE));
    await db.exec(leggiMigrazione(CORREZIONE));
  }
  for (const nome of ['refund_render_credit_all', 'sweep_stuck_render_sessions']) {
    await db.exec(ultimaDefinizione(nome, { finoA }).sql);
  }
  await db.exec(leggiMigrazione('20281214110000_render_rimborsi_solo_server.sql'));
  await db.exec('RESET ROLE');
  return db;
}

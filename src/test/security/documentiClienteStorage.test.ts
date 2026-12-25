/**
 * I file dei clienti seguono i permessi della loro tabella (22/12/2026).
 *
 * Il bucket customer-documents (carte d'identità, codici fiscali) guardava solo la cartella
 * dell'azienda: chi non aveva «Vedi clienti» vedeva zero righe in customer_documents, ma apriva
 * e cancellava i file. Qui la migrazione gira su un database vero in memoria, con le funzioni
 * dei permessi ridotte a una tabella: si prova la regola, non il calcolo dei permessi.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CARTELLA = "supabase/migrations";
const REGOLE = ["customer_documents_storage_read", "customer_documents_storage_insert", "customer_documents_storage_delete"];
const MIGRAZIONE = "20291231143000_documenti_cliente_storage_permessi.sql";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B] = [id(1), id(2)];
const CLIENTE = id(20);
const [MODIFICA, VEDE, COMMESSA, NIENTE, ALTRA_COMMESSA] = [31, 32, 33, 34, 35].map(id);
const CARTA = `${A}/${CLIENTE}/identity/1-carta.jpg`;
const MINIATURA = `${A}/${CLIENTE}/identity/miniature/1-carta.jpg`;
const CONTRATTO = `${A}/${CLIENTE}/contract/2-contratto.pdf`;
const SENZA_RIGA = `${A}/${CLIENTE}/identity/3-orfano.jpg`;
const DI_B = `${B}/${CLIENTE}/identity/4-altro.jpg`;

const db = new PGlite();

async function come<T>(utente: string, lavoro: () => Promise<T>): Promise<T> {
  await db.exec(`begin; set local test.uid = '${utente}'; set local role authenticated;`);
  try { return await lavoro(); } finally { await db.exec("rollback"); }
}
const leggibili = (utente: string) => come(utente, async () =>
  (await db.query<{ name: string }>("select name from storage.objects order by name")).rows.map((r) => r.name));
const carica = (utente: string, nome: string) => come(utente, async () =>
  (await db.query("insert into storage.objects(bucket_id, name) values ('customer-documents', $1) returning id", [nome])).rows.length);
const cancella = (utente: string) => come(utente, async () =>
  (await db.query("delete from storage.objects where name = $1 returning id", [CARTA])).rows.length);

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage; create schema private;
    grant usage on schema auth, storage, private to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant select, insert, delete on storage.objects to authenticated;
    create policy customer_documents_storage_read on storage.objects for select to authenticated using (true);
    create table public.customer_documents(company_id uuid, customer_id uuid, document_type text, file_path text, thumb_path text);
    create table public.orders(id uuid, company_id uuid, customer_id uuid);
    create table public.permessi(utente uuid, azienda uuid, permesso text);
    create table public.commesse_visibili(utente uuid, commessa uuid);
    create function public.azienda_del_percorso(p text) returns uuid language sql immutable as $$
      select case when split_part(p, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(p, '/', 1)::uuid end $$;
    create function public.has_permission_for_company(u uuid, p text, c uuid) returns boolean language sql stable security definer as $$
      select exists(select 1 from public.permessi x where x.utente = u and x.permesso = p and x.azienda = c) $$;
    create function public.puo_vedere_commessa(o uuid) returns boolean language sql stable security definer as $$
      select exists(select 1 from public.commesse_visibili v where v.utente = auth.uid() and v.commessa = o) $$;
    insert into public.permessi values ('${MODIFICA}','${A}','can_edit_customers'), ('${VEDE}','${A}','can_view_customers');
    insert into public.orders values ('${id(40)}','${A}','${CLIENTE}'), ('${id(41)}','${A}','${id(21)}');
    insert into public.commesse_visibili values ('${COMMESSA}','${id(40)}'), ('${ALTRA_COMMESSA}','${id(41)}');
    insert into public.customer_documents values
      ('${A}','${CLIENTE}','identity','${CARTA}','${MINIATURA}'), ('${A}','${CLIENTE}','contract','${CONTRATTO}',null),
      ('${B}','${CLIENTE}','identity','${DI_B}',null);
    insert into storage.objects(bucket_id, name) values
      ${[CARTA, MINIATURA, CONTRATTO, SENZA_RIGA, DI_B].map((n) => `('customer-documents','${n}')`).join(",")};
  `);
  const sql = readFileSync(join(CARTELLA, MIGRAZIONE), "utf8");
  await db.exec(`begin; ${sql} commit;`);
  await db.exec(`begin; ${sql} commit;`); // si può rilanciare
}, 60_000);
afterAll(() => db.close());

describe("file dei clienti: gli stessi permessi della tabella", () => {
  const DI_A = [CARTA, MINIATURA, CONTRATTO, SENZA_RIGA].sort();

  it("chi vede o modifica i clienti legge i file della sua azienda, non quelli di un'altra", async () => {
    expect(await leggibili(VEDE)).toEqual(DI_A);
    expect(await leggibili(MODIFICA)).toEqual(DI_A);
  });

  it("chi non ha permessi sui clienti non legge niente", async () => {
    expect(await leggibili(NIENTE)).toEqual([]);
    expect(await leggibili(ALTRA_COMMESSA)).toEqual([]);
  });

  it("chi vede la commessa del cliente legge i documenti personali che la commessa gli mostra", async () => {
    expect(await leggibili(COMMESSA)).toEqual([CARTA, MINIATURA].sort());
  });

  it("carica, con RETURNING e prima della riga, solo chi modifica i clienti", async () => {
    const nuovo = `${A}/${CLIENTE}/other/9-nuovo.pdf`;
    expect(await carica(MODIFICA, nuovo)).toBe(1);
    for (const utente of [VEDE, COMMESSA, NIENTE]) await expect(carica(utente, nuovo)).rejects.toMatchObject({ code: "42501" });
    await expect(carica(MODIFICA, `${B}/${CLIENTE}/other/9-nuovo.pdf`)).rejects.toMatchObject({ code: "42501" });
    await expect(carica(MODIFICA, "senza-azienda.pdf")).rejects.toMatchObject({ code: "42501" });
  });

  it("cancella solo chi modifica i clienti", async () => {
    expect(await cancella(MODIFICA)).toBe(1);
    for (const utente of [VEDE, COMMESSA, NIENTE]) expect(await cancella(utente)).toBe(0);
  });

  it("nessuna migrazione successiva riscrive le regole senza il controllo dei permessi", () => {
    const dopo = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql") && f >= MIGRAZIONE).sort();
    for (const regola of REGOLE) {
      const definizioni = dopo.flatMap((f) =>
        [...readFileSync(join(CARTELLA, f), "utf8").matchAll(new RegExp(`create policy "?${regola}"?[\\s\\S]*?;`, "gi"))].map((m) => m[0]));
      expect(definizioni.length, regola).toBeGreaterThan(0);
      expect(definizioni[definizioni.length - 1], regola).toContain("private.documento_cliente_accesso(name,");
    }
  });
});

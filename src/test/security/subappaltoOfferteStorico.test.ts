/** Le versioni di un'offerta: la migrazione provata sull'archivio vero, con link della ditta e correzioni dell'ufficio. */
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, COMMESSA, ALFA, UFFICIO, R1, CONTRATTO, SAL, PAGAMENTO, F_ACCONTO, F_SAL] = [1, 2, 3, 5, 11, 30, 40, 41, 42, 43].map(id);
const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8").replace(/^(BEGIN|COMMIT);$/gmi, "");
const NUOVA = "20300217090000_offerte_con_storico.sql";
const nuova = readFileSync([`supabase/migrations/${NUOVA}`, `supabase/migrations-pending/${NUOVA}`].find(existsSync)!, "utf8");
type Richiesta = { id: string; offerta?: Record<string, unknown>; revisioni?: Array<{ offerta: Record<string, unknown>; il: string; chi?: string }> };
let db: PGlite;
const op = async (o: unknown) => (await db.query<{ r: { richieste: Richiesta[] } }>("select public.registro_subappalto($1,$2,$3) r",
  [AZIENDA, COMMESSA, o === null ? null : JSON.stringify(o)])).rows[0].r.richieste.find((x) => x.id === R1)!;
const offerta = (muro: number, riferimento: string) => ({ data: "2026-12-01", riferimento, prezzi: { muro } });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth; create schema private; create schema storage;
    create publication supabase_realtime;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('prova.utente',true),'')::uuid$$;
    create table public.profiles(id uuid primary key, first_name text, last_name text);
    create table public.orders(id uuid primary key, company_id uuid, deleted_at timestamptz, assigned_to uuid, destination_warehouse_id uuid, order_code text, work_address text);
    create table public.subappaltatori(id uuid primary key, company_id uuid, ragione_sociale text, indirizzo text, piva text, email text, is_active boolean default true, user_id uuid);
    create table public.subappaltatori_sicurezza(id uuid primary key, campo_subappaltatore_id uuid);
    create table public.contratti_subappalto(id uuid primary key, order_id uuid, company_id uuid, subappaltatore_id uuid);
    create table public.order_work_phases(id uuid primary key, company_id uuid, order_id uuid);
    create table public.order_work_subphases(id uuid primary key, phase_id uuid);
    create table public.order_work_phase_voci(id uuid primary key, company_id uuid, order_id uuid, phase_id uuid);
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function public.get_my_company_id() returns uuid language sql as $$select '${AZIENDA}'::uuid$$;
    create function private.office_visible_order(uuid) returns boolean language sql as $$select true$$;
    create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql as $$select true$$;
    create function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql as $$select true$$;
    create table public.company_costs(id uuid primary key, company_id uuid);
    create table public.sal_subappaltatori(id uuid primary key, company_id uuid, contratto_id uuid, numero_sal int);
    create table public.fatture_ricevute(company_id uuid, contratto_subappalto_id uuid, company_cost_id uuid, subappalto_acconto boolean);
    create table public.prima_nota_entries(id uuid primary key, company_id uuid, direction text, entry_date date, amount numeric, cost_id uuid, sal_sub_id uuid, reversal_of uuid);
    create function public.spesa_pagamento_autorizza(uuid) returns void language sql as $$select$$;
    create function public.spesa_pagamento_sincronizza(uuid) returns void language sql as $$select$$;
  `);
  for (const m of ["20290420120000_registro_subappalto_commessa.sql", "20291216230000_richieste_multiple_portale.sql", "20291216231000_subappalto_segnali.sql",
    "20300130120000_subappalto_annulla_richiesta.sql", "20300130130000_subappalto_risposta_da_link.sql"]) await db.exec(migrazione(m));
  // Le due funzioni del collegamento, dal loro file.
  const collega = readFileSync("supabase/migrations/20281028060020_pagamenti_collegamenti_banca_sal.sql", "utf8");
  for (const nome of ["collega_pagamento_sal_fattura", "pagamento_costo_sal_da_collegare"])
    await db.exec(new RegExp(`create or replace function public\\.${nome}[\\s\\S]*?end \\$\\$;`, "i").exec(collega)![0]);
  await db.exec(nuova); await db.exec(nuova);
  await db.exec(`insert into public.profiles values('${UFFICIO}','Ada','Bianchi');
    insert into public.orders(id,company_id,order_code) values('${COMMESSA}','${AZIENDA}','C-1');
    insert into public.subappaltatori(id,company_id,ragione_sociale) values('${ALFA}','${AZIENDA}','Alfa');
    insert into public.contratti_subappalto values('${CONTRATTO}','${COMMESSA}','${AZIENDA}','${ALFA}');
    insert into public.sal_subappaltatori values('${SAL}','${AZIENDA}','${CONTRATTO}',1);
    insert into public.company_costs values('${F_ACCONTO}','${AZIENDA}'),('${F_SAL}','${AZIENDA}');
    insert into public.fatture_ricevute values('${AZIENDA}','${CONTRATTO}','${F_ACCONTO}',true),('${AZIENDA}','${CONTRATTO}','${F_SAL}',null);
    insert into public.prima_nota_entries values('${PAGAMENTO}','${AZIENDA}','uscita','2026-12-01',100,null,'${SAL}',null);`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await db.exec(`select set_config('prova.utente','${UFFICIO}',false); delete from private.registro_subappalto_commessa; delete from private.link_preventivo`);
  await op({ tipo: "crea", richiesta: { id: R1, dittaId: ALFA, creataIl: "2026-12-01", revisioni: [{ offerta: { prezzi: { muro: 1 } }, il: "finta" }],
    righe: [{ id: "muro", ambito: "altri-lavori", descrizione: "Muro", quantita: 10, unita: "mq" }] } });
});

it("ogni correzione conserva la versione di prima, in ordine, con chi l'ha sostituita", async () => {
  const prima = await op({ tipo: "offerta", id: R1, precedente: null, offerta: offerta(25, "mail") });
  expect(prima).not.toHaveProperty("revisioni");
  const seconda = await op({ tipo: "offerta", id: R1, precedente: prima.offerta, offerta: offerta(23, "tel.") });
  const terza = await op({ tipo: "offerta", id: R1, precedente: seconda.offerta, offerta: offerta(22, "tel. 2") });
  expect(terza.offerta).toEqual(offerta(22, "tel. 2"));
  expect(terza.revisioni!.map((v) => [v.offerta, v.chi])).toEqual([[offerta(25, "mail"), "Ada Bianchi"], [offerta(23, "tel."), "Ada Bianchi"]]);
});

it("salvare la stessa offerta o collegare il contratto non crea una versione", async () => {
  const r = await op({ tipo: "offerta", id: R1, precedente: null, offerta: offerta(25, "mail") });
  await op({ tipo: "offerta", id: R1, precedente: r.offerta, offerta: offerta(25, "mail") });
  const collegata = await op({ tipo: "contratto", id: R1, contrattoId: CONTRATTO, daOfferta: true });
  expect(collegata.offerta).toMatchObject({ contrattoId: CONTRATTO });
  expect(collegata).not.toHaveProperty("revisioni");
});

it("la ditta dal suo link non vede le versioni né chi le ha cambiate", async () => {
  await op({ tipo: "invia", id: R1 });
  const gettone = (await db.query<{ g: string }>("select public.link_preventivo($1,$2,$3) g", [AZIENDA, COMMESSA, R1])).rows[0].g;
  const impronta = createHash("sha256").update(gettone).digest("hex");
  await db.query("select public.preventivo_da_link($1,$2)", [impronta, JSON.stringify({ prezzi: { muro: 30 } })]);
  const r = await op(null);
  await op({ tipo: "offerta", id: R1, precedente: r.offerta, offerta: offerta(28, "tel.") });
  expect((await op(null)).revisioni).toHaveLength(1);
  const pagina = JSON.stringify((await db.query("select public.preventivo_da_link($1) r", [impronta])).rows[0]);
  // Il prezzo come valore, non le cifre ovunque: nella pagina ci sono anche orari, e «28» capita nei secondi.
  const prezzo = (n: number) => new RegExp(`:"?${n}(\\.0+)?"?[,}\\]]`);
  expect(pagina).toMatch(prezzo(30));
  expect(pagina).not.toMatch(prezzo(28));
  expect(pagina).not.toMatch(/revisioni|Bianchi/);
});

it("un pagamento di SAL si collega alla fattura del SAL, mai a quella d'acconto", async () => {
  const proposti = async (costo: string) => (await db.query<{ r: unknown[] }>("select public.pagamento_costo_sal_da_collegare($1) r", [costo])).rows[0].r;
  expect(await proposti(F_ACCONTO)).toEqual([]);
  expect(await proposti(F_SAL)).toHaveLength(1);
  await expect(db.query("select public.collega_pagamento_sal_fattura($1,$2)", [PAGAMENTO, F_ACCONTO])).rejects.toThrow(/non attribuibile/);
  await db.query("select public.collega_pagamento_sal_fattura($1,$2)", [PAGAMENTO, F_SAL]);
  expect((await db.query<{ cost_id: string }>("select cost_id from public.prima_nota_entries")).rows[0].cost_id).toBe(F_SAL);
});

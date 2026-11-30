/**
 * La quadratura delle Ri.Ba. contro le distinte della banca (30/11/2026).
 *
 * Il test che conta è l'abbinamento: la prima versione diceva «la prima distinta
 * con data uguale o successiva alla scadenza» e la distinta più vecchia si
 * prendeva tutto l'arretrato precedente al collegamento della banca (su Vulcano
 * 375 Ri.Ba. per 644.429 €, scarto +1207%). Qui si verifica che una Ri.Ba.
 * appartenga solo alla distinta che la ritira entro una settimana, e che il
 * resto esca nelle tre righe a sé.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { scartoGrave, vociDaMostrare, type Quadratura } from "@/lib/finance/quadraturaScadenzario";

const sql = readFileSync("supabase/migrations/20290706800000_riba_quadratura_finestra_di_ritiro.sql", "utf8");
const AZIENDA = "a0000000-0000-4000-a000-000000000001";

let db: PGlite;
type Riga = { riga: string; data_distinta: string | Date | null; importo_banca: number | null;
              riba_nostre: number; importo_nostro: number; scarto: number | null };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${AZIENDA}'::uuid$$;
    create type app_role as enum ('super_admin');
    create function ai_is_service_role() returns boolean language sql as $$select true$$;
    create function has_role(uuid, app_role) returns boolean language sql as $$select false$$;
    create function puo_vedere_costi(uuid) returns boolean language sql as $$select false$$;
    create table bank_transactions(id uuid primary key default gen_random_uuid(), company_id uuid,
      booking_date date, amount numeric, description text, reconciliation_status text);
    create table rate_fornitori(id uuid primary key default gen_random_uuid(), company_id uuid,
      metodo text, stato text, scadenza date, pagata_il date, importo numeric);
  `);
  await db.exec(sql);
  const distinta = (data: string, importo: number, stato: string | null) =>
    db.query(
      `insert into bank_transactions(company_id, booking_date, amount, description, reconciliation_status)
       values ($1, $2::date, -($3::numeric), 'RITIRO DISPOSIZIONE ELETTRONICA RIBA RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0030', $4)`,
      [AZIENDA, data, importo, stato]);
  const riba = (scadenza: string | null, importo: number, pagata: string | null = null, stato = "da_pagare") =>
    db.query(
      `insert into rate_fornitori(company_id, metodo, stato, scadenza, pagata_il, importo)
       values ($1, 'riba', $2, $3, $4, $5)`,
      [AZIENDA, stato, scadenza, pagata, importo]);

  // La banca è collegata da agosto: due distinte.
  await distinta("2026-08-31", 1000, "pending");
  await distinta("2026-11-02", 500, "reconciled");
  await riba("2026-08-31", 900);          // dentro la distinta di agosto
  await riba("2026-10-31", 400);          // ritirata il 2 novembre, entro la settimana
  await riba("2026-04-30", 7000);         // arretrato di aprile: nessuna distinta la copre
  await riba("2027-01-31", 2500);         // futura
  await riba(null, 300, "2026-08-28", "pagata"); // senza scadenza, ma pagata: vale il giorno del pagamento
  await riba(null, 50);                   // senza scadenza né pagamento
  await riba("2026-08-31", 99, null, "stornata"); // stornata: non conta
});
afterAll(async () => { await db?.close(); });

async function leggi(): Promise<Record<string, Riga>> {
  const r = await db.query<Riga>("select * from public.riba_quadratura_distinte($1)", [AZIENDA]);
  const per: Record<string, Riga> = {};
  // PGlite restituisce una `date` come oggetto Date: la chiave è il giorno in ISO.
  for (const x of r.rows) per[x.data_distinta ? new Date(x.data_distinta).toISOString().slice(0, 10) : x.riga] = x;
  return per;
}

describe("riba_quadratura_distinte", () => {
  it("la distinta prende solo le Ri.Ba. che ritira entro una settimana", async () => {
    const r = await leggi();
    // Agosto: la Ri.Ba. del 31/08 e quella pagata il 28/08, non l'arretrato di aprile.
    expect(Number(r["2026-08-31"].importo_nostro)).toBe(1200);
    expect(r["2026-08-31"].riba_nostre).toBe(2);
    expect(Number(r["2026-08-31"].scarto)).toBe(200);
  });

  it("le Ri.Ba. del 31/10 stanno nella distinta del 2 novembre", async () => {
    const r = await leggi();
    expect(Number(r["2026-11-02"].importo_nostro)).toBe(400);
    expect(r["2026-11-02"].riba_nostre).toBe(1);
    expect(Number(r["2026-11-02"].scarto)).toBe(-100);
  });

  it("l'arretrato precedente alla banca non si scarica sulla prima distinta", async () => {
    const r = await leggi();
    expect(Number(r.senza_distinta.importo_nostro)).toBe(7000);
    expect(r.senza_distinta.riba_nostre).toBe(1);
    expect(r.senza_distinta.importo_banca).toBeNull();
  });

  it("le Ri.Ba. oltre l'ultima distinta sono «future», non uno scarto", async () => {
    const r = await leggi();
    expect(Number(r.futura.importo_nostro)).toBe(2500);
  });

  it("una Ri.Ba. senza scadenza né pagamento resta a sé", async () => {
    const r = await leggi();
    expect(Number(r.senza_data.importo_nostro)).toBe(50);
  });

  it("dice se la distinta è stata abbinata in piattaforma", async () => {
    const r = await leggi();
    expect(r["2026-08-31"].importo_banca).not.toBeNull();
    expect((r["2026-08-31"] as unknown as { riconciliata: boolean }).riconciliata).toBe(false);
    expect((r["2026-11-02"] as unknown as { riconciliata: boolean }).riconciliata).toBe(true);
  });
});

describe("le voci del riquadro", () => {
  const vuota = (quante = 0, importo = 0) => ({ quante, importo });
  const base: Quadratura = {
    fatture_non_registrate: vuota(), rate_senza_data: vuota(), note_credito_scollegate: vuota(),
    distinte_non_riconciliate: vuota(), distinte_con_scarto: vuota(), uscite_banca_non_abbinate: vuota(),
  };

  it("con tutto a zero il riquadro non ha niente da dire", () => {
    expect(vociDaMostrare(base)).toEqual([]);
    expect(vociDaMostrare(undefined)).toEqual([]);
  });

  it("uno scarto sotto l'euro è arrotondamento", () => {
    expect(scartoGrave(0.4)).toBe(false);
    expect(scartoGrave(-0.99)).toBe(false);
    expect(scartoGrave(-7542.56)).toBe(true);
    expect(scartoGrave(null)).toBe(false);
  });

  it("mostra solo le voci che non sono a zero, le distinte per prime", () => {
    const voci = vociDaMostrare({
      ...base,
      rate_senza_data: vuota(98, 147424.82),
      distinte_con_scarto: { quante: 4, scarto_massimo: 19087.4 },
      note_credito_scollegate: vuota(33, 71581.1),
    });
    expect(voci.map((v) => v.chiave)).toEqual(["distinte_con_scarto", "note_credito_scollegate", "rate_senza_data"]);
    expect(voci[0].voce.scarto_massimo).toBe(19087.4);
  });
});

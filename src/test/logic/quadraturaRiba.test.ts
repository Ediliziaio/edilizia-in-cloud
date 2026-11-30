/**
 * La quadratura delle Ri.Ba. e dei RID contro gli addebiti della banca (30/11/2026).
 *
 * Il test che conta è l'abbinamento: la prima versione diceva «la prima distinta
 * con data uguale o successiva alla scadenza» e la distinta più vecchia si
 * prendeva tutto l'arretrato precedente al collegamento della banca (su Vulcano
 * 375 Ri.Ba. per 644.429 €, scarto +1207%). Qui si verifica che una rata
 * appartenga solo all'addebito che la ritira entro una settimana, e che il
 * resto esca nelle righe a sé.
 *
 * Dal 30/11 (lotto RID) ci sono due cose in più da tenere:
 *   · Ri.Ba. e RID non si sommano mai nella stessa riga, nemmeno quando la
 *     banca li addebita lo stesso giorno;
 *   · il confronto è per GIORNO, non per movimento: la banca addebita quattro
 *     RID diversi il 2 settembre, e assegnarli tutti al primo inventava tre
 *     scarti che non esistono.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { scartoGrave, vociDaMostrare, type Quadratura } from "@/lib/finance/quadraturaScadenzario";

const sql = readFileSync("supabase/migrations/20290707810000_quadratura_riba_e_rid.sql", "utf8")
  // Il file contiene anche `scadenzario_quadratura`, che legge mezzo schema:
  // qui si prova l'assegnazione, che sta nella prima metà.
  .split("create or replace function public.scadenzario_quadratura")[0];
const AZIENDA = "a0000000-0000-4000-a000-000000000001";

let db: PGlite;
type Riga = { riga: string; strumento: string; data_distinta: string | Date | null;
              movimento_id: string | null; importo_banca: number | null; riconciliata: boolean | null;
              riba_nostre: number; importo_nostro: number; scarto: number | null };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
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
  const addebito = (data: string, importo: number, stato: string | null, causale: string) =>
    db.query(
      `insert into bank_transactions(company_id, booking_date, amount, description, reconciliation_status)
       values ($1, $2::date, -($3::numeric), $4, $5)`,
      [AZIENDA, data, importo, causale, stato]);
  const distinta = (data: string, importo: number, stato: string | null) =>
    addebito(data, importo, stato, "RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0030");
  const sdd = (data: string, importo: number, stato: string | null, chi = "Wind Tre S.p.A.") =>
    addebito(data, importo, stato, `SDD Core - Richiesta Incasso SEPA ${chi}`);
  const rata = (metodo: string, scadenza: string | null, importo: number,
                pagata: string | null = null, stato = "da_pagare") =>
    db.query(
      `insert into rate_fornitori(company_id, metodo, stato, scadenza, pagata_il, importo)
       values ($1, $2, $3, $4, $5, $6)`,
      [AZIENDA, metodo, stato, scadenza, pagata, importo]);

  // La banca è collegata da agosto: due distinte Ri.Ba.
  await distinta("2026-08-31", 1000, "pending");
  await distinta("2026-11-02", 500, "reconciled");
  await rata("riba", "2026-08-31", 900);          // dentro la distinta di agosto
  await rata("riba", "2026-10-31", 400);          // ritirata il 2 novembre, entro la settimana
  await rata("riba", "2026-04-30", 7000);         // arretrato di aprile: nessuna distinta la copre
  await rata("riba", "2027-01-31", 2500);         // futura
  await rata("riba", null, 300, "2026-08-28", "pagata"); // senza scadenza, ma pagata: vale il pagamento
  await rata("riba", null, 50);                   // senza scadenza né pagamento
  await rata("riba", "2026-08-31", 99, null, "stornata"); // stornata: non conta

  // Lo stesso 31 agosto la banca addebita anche due RID, da due mandati diversi.
  await sdd("2026-08-31", 60, "pending", "Fastweb S.p.A.");
  await sdd("2026-08-31", 40, "pending", "Wind Tre S.p.A.");
  await rata("rid", "2026-08-31", 100);           // la coppia di RID fa esattamente 100
  await rata("rid", "2026-05-31", 777);           // RID arretrato
});
afterAll(async () => { await db?.close(); });

async function leggi(): Promise<Record<string, Riga>> {
  const r = await db.query<Riga>("select * from public.riba_quadratura_distinte($1)", [AZIENDA]);
  const per: Record<string, Riga> = {};
  // PGlite restituisce una `date` come oggetto Date: la chiave è strumento + giorno in ISO.
  for (const x of r.rows) {
    const quando = x.data_distinta ? new Date(x.data_distinta).toISOString().slice(0, 10) : x.riga;
    per[`${x.strumento}:${quando}`] = x;
  }
  return per;
}

describe("riba_quadratura_distinte", () => {
  it("la distinta prende solo le Ri.Ba. che ritira entro una settimana", async () => {
    const r = await leggi();
    // Agosto: la Ri.Ba. del 31/08 e quella pagata il 28/08, non l'arretrato di aprile.
    expect(Number(r["riba:2026-08-31"].importo_nostro)).toBe(1200);
    expect(r["riba:2026-08-31"].riba_nostre).toBe(2);
    expect(Number(r["riba:2026-08-31"].scarto)).toBe(200);
  });

  it("le Ri.Ba. del 31/10 stanno nella distinta del 2 novembre", async () => {
    const r = await leggi();
    expect(Number(r["riba:2026-11-02"].importo_nostro)).toBe(400);
    expect(r["riba:2026-11-02"].riba_nostre).toBe(1);
    expect(Number(r["riba:2026-11-02"].scarto)).toBe(-100);
  });

  it("l'arretrato precedente alla banca non si scarica sulla prima distinta", async () => {
    const r = await leggi();
    expect(Number(r["riba:senza_distinta"].importo_nostro)).toBe(7000);
    expect(r["riba:senza_distinta"].riba_nostre).toBe(1);
    expect(r["riba:senza_distinta"].importo_banca).toBeNull();
  });

  it("le Ri.Ba. oltre l'ultima distinta sono «future», non uno scarto", async () => {
    const r = await leggi();
    expect(Number(r["riba:futura"].importo_nostro)).toBe(2500);
  });

  it("una Ri.Ba. senza scadenza né pagamento resta a sé", async () => {
    const r = await leggi();
    expect(Number(r["riba:senza_data"].importo_nostro)).toBe(50);
  });

  it("dice se la distinta è stata abbinata in piattaforma", async () => {
    const r = await leggi();
    expect(r["riba:2026-08-31"].importo_banca).not.toBeNull();
    expect(r["riba:2026-08-31"].riconciliata).toBe(false);
    expect(r["riba:2026-11-02"].riconciliata).toBe(true);
  });

  it("i RID stanno in righe loro: lo stesso giorno non si somma con le Ri.Ba.", async () => {
    const r = await leggi();
    // Lo stesso 31/08 ci sono due righe, una per strumento, con numeri diversi.
    expect(Number(r["riba:2026-08-31"].importo_banca)).toBe(1000);
    expect(Number(r["rid:2026-08-31"].importo_banca)).toBe(100);
    expect(Number(r["rid:2026-08-31"].importo_nostro)).toBe(100);
    expect(Number(r["rid:2026-08-31"].scarto)).toBe(0);
  });

  it("due addebiti dello stesso giorno fanno una riga sola, e non si abbina da lì", async () => {
    const r = await leggi();
    // Il confronto è sul totale del giorno: due RID per 60 + 40 contro una rata
    // da 100. Senza `movimento_id` non si offre il comando, perché non si sa
    // quale dei due movimenti chiuda quella rata.
    expect(r["rid:2026-08-31"].riba_nostre).toBe(1);
    expect(r["rid:2026-08-31"].movimento_id).toBeNull();
    // Dove l'addebito è uno, invece, il movimento c'è.
    expect(r["riba:2026-08-31"].movimento_id).not.toBeNull();
  });

  it("l'arretrato dei RID non finisce in quello delle Ri.Ba.", async () => {
    const r = await leggi();
    expect(Number(r["rid:senza_distinta"].importo_nostro)).toBe(777);
    expect(Number(r["riba:senza_distinta"].importo_nostro)).toBe(7000);
  });
});

describe("le voci del riquadro", () => {
  const vuota = (quante = 0, importo = 0) => ({ quante, importo });
  const base: Quadratura = {
    fatture_non_registrate: vuota(), rate_senza_data: vuota(), note_credito_scollegate: vuota(),
    distinte_non_riconciliate: vuota(), rid_non_abbinati: vuota(),
    distinte_con_scarto: vuota(), uscite_banca_non_abbinate: vuota(),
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

  it("i RID da abbinare sono una voce a sé, dopo le distinte Ri.Ba.", () => {
    const voci = vociDaMostrare({
      ...base,
      distinte_non_riconciliate: vuota(4, 386663.68),
      rid_non_abbinati: vuota(19, 11052.45),
    });
    expect(voci.map((v) => v.chiave)).toEqual(["distinte_non_riconciliate", "rid_non_abbinati"]);
    expect(voci[1].voce.importo).toBe(11052.45);
  });
});

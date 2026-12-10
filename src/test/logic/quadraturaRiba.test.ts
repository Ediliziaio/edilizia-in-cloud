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
 * Dal 30/11 ci sono i RID, e sono un'altra cosa:
 *   · Ri.Ba. e RID non si sommano mai nella stessa riga, nemmeno quando la
 *     banca li addebita lo stesso giorno;
 *   · una distinta Ri.Ba. è un BLOCCO e si confronta a totale di giornata; un
 *     RID è un mandato, e si accoppia a UNA rata per importo esatto. Sommare i
 *     RID di una giornata contro le rate della settimana produceva percentuali
 *     inventate (+5935% su Vulcano);
 *   · si accoppia solo quando la scelta è unica da entrambi i lati. Allineare
 *     per ordine di data non funziona, e il test lo tiene: undici rate mensili
 *     e quattro addebiti (la banca è collegata da agosto) non si allineano, e
 *     ordinando non si formava nessuna delle coppie vere.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { scartoGrave, vociDaMostrare, type Quadratura } from "@/lib/finance/quadraturaScadenzario";

// Il primo file contiene anche `scadenzario_quadratura`, che legge mezzo
// schema: qui si prova l'assegnazione, che sta nella prima metà. Il secondo
// corregge l'accoppiamento dei RID e va applicato dopo, come in produzione.
const sql = readFileSync("supabase/migrations/20290707810000_quadratura_riba_e_rid.sql", "utf8")
  .split("create or replace function public.scadenzario_quadratura")[0];
const sqlRid = readFileSync("supabase/migrations/20290707830000_rid_accoppiati_per_importo.sql", "utf8")
  // `distinta_proposta` è del lotto dell'abbinamento e qui non serve.
  .split("create or replace function public.distinta_proposta")[0];
const sqlCausale = readFileSync("supabase/migrations/20290707840000_quadratura_porta_la_causale.sql", "utf8");
const AZIENDA = "a0000000-0000-4000-a000-000000000001";

let db: PGlite;
type Riga = { riga: string; strumento: string; data_distinta: string | Date | null;
              movimento_id: string | null; importo_banca: number | null; riconciliata: boolean | null;
              riba_nostre: number; importo_nostro: number; scarto: number | null; scarto_pct: number | null; causale: string | null };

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
  await db.exec(sqlRid);
  await db.exec(sqlCausale);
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

  // Lo stesso 31 agosto la banca addebita anche due RID, da due mandati diversi:
  // ognuno si accoppia alla SUA rata, e non si sommano fra loro.
  await sdd("2026-08-31", 60, "pending", "Fastweb S.p.A.");
  await sdd("2026-08-31", 40, "pending", "Wind Tre S.p.A.");
  await rata("rid", "2026-08-31", 60);
  await rata("rid", "2026-08-30", 40);
  await rata("rid", "2026-05-31", 777);           // RID arretrato, mai addebitato
  // Un addebito che in piattaforma non ha nessuna rata (lo Stellantis di Vulcano).
  await sdd("2026-09-07", 347.86, "pending", "STELLANTIS FINANCIAL");
  // Due rate dello stesso importo nella stessa finestra: la scelta non è unica,
  // quindi non si accoppia niente e lo si va a vedere.
  await sdd("2026-10-05", 500, "pending", "Pillar srl");
  await rata("rid", "2026-10-01", 500);
  await rata("rid", "2026-10-02", 500);
  // Il leasing mensile da 97,60 €: rate da giugno, banca collegata da agosto.
  // Ordinando per data non si accoppiava nulla; con l'univocità sì.
  for (const giorno of ["2026-06-30", "2026-07-31", "2026-08-31", "2026-09-30"])
    await rata("rid", giorno, 97.6);
  await sdd("2026-08-31", 97.6, "pending", "I.V.N.G. S.p.a.");
  await sdd("2026-09-30", 97.6, "pending", "I.V.N.G. S.p.a.");
});
afterAll(async () => { await db?.close(); });

async function righe(): Promise<Riga[]> {
  const r = await db.query<Riga>("select * from public.riba_quadratura_distinte($1)", [AZIENDA]);
  return r.rows;
}
const giorno = (d: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : null);
/** I RID di un giorno: più di uno, perché ogni addebito ha la sua riga. */
const righeRid = (tutte: Riga[], data: string) =>
  tutte.filter((x) => x.strumento === "rid" && x.riga === "distinta" && giorno(x.data_distinta) === data);

async function leggi(): Promise<Record<string, Riga>> {
  const r = await db.query<Riga>("select * from public.riba_quadratura_distinte($1)", [AZIENDA]);
  const per: Record<string, Riga> = {};
  // PGlite restituisce una `date` come oggetto Date: la chiave è strumento + giorno in ISO.
  // Per le Ri.Ba. la chiave basta (una distinta per giorno); i RID di un giorno
  // sono più di uno e si leggono con `righeRid`.
  for (const x of r.rows) per[`${x.strumento}:${giorno(x.data_distinta) ?? x.riga}`] = x;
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

  it("i RID non si sommano con le Ri.Ba. dello stesso giorno", async () => {
    const r = await leggi();
    expect(Number(r["riba:2026-08-31"].importo_banca)).toBe(1000);
    // Il 31/08 ci sono tre addebiti RID (60, 40, 97,60): righe distinte, non 1.000.
    expect(righeRid(await righe(), "2026-08-31")).toHaveLength(3);
  });

  it("ogni RID si accoppia alla sua rata, uno a uno, e il movimento c'è", async () => {
    const rid = righeRid(await righe(), "2026-08-31");
    const sessanta = rid.find((x) => Number(x.importo_banca) === 60)!;
    const quaranta = rid.find((x) => Number(x.importo_banca) === 40)!;
    for (const x of [sessanta, quaranta]) {
      expect(x.riba_nostre).toBe(1);
      expect(Number(x.scarto)).toBe(0);
      // Da qui si abbina: l'addebito è uno e la rata è una.
      expect(x.movimento_id).not.toBeNull();
    }
  });

  it("un addebito senza nessuna rata dello stesso importo è uno scarto pieno", async () => {
    const rid = righeRid(await righe(), "2026-09-07");
    expect(rid).toHaveLength(1);
    expect(rid[0].riba_nostre).toBe(0);
    expect(Number(rid[0].scarto)).toBe(-347.86);
    // Mai una percentuale inventata: al massimo -100%, cioè «non c'è».
    expect(Number(rid[0].scarto_pct)).toBe(-100);
    // E porta la causale della banca, che è l'unica cosa utile quando non c'è
    // nessuna rata da mostrare: dice quale addebito andare a cercare.
    expect(rid[0].causale).toContain("STELLANTIS FINANCIAL");
  });

  it("la causale c'è per un addebito solo, non per due nello stesso giorno", async () => {
    const tutte = await righe();
    // Il 31/08 la distinta Ri.Ba. è una: la causale c'è.
    const unaSola = tutte.find((x) => x.strumento === "riba" && giorno(x.data_distinta) === "2026-08-31")!;
    expect(unaSola.causale).toContain("RITIRO DISPOSIZIONE ELETTRONICA RIBA");
    // Le righe riassuntive (futura, senza_distinta, senza_data) non ne hanno:
    // non sono un movimento.
    expect(tutte.find((x) => x.riga === "senza_distinta")!.causale).toBeNull();
  });

  it("con due rate possibili non si accoppia niente, e lo si va a vedere", async () => {
    const rid = righeRid(await righe(), "2026-10-05");
    expect(rid[0].riba_nostre).toBe(0);
    expect(Number(rid[0].scarto)).toBe(-500);
  });

  it("undici rate mensili e la banca collegata a metà: le coppie vere si formano", async () => {
    // È il caso che l'allineamento per ordine di data sbagliava tutto: le rate
    // da 97,60 € partono da giugno, gli addebiti da agosto.
    for (const giorno of ["2026-08-31", "2026-09-30"]) {
      const x = righeRid(await righe(), giorno).find((y) => Number(y.importo_banca) === 97.6)!;
      expect(x.riba_nostre).toBe(1);
      expect(Number(x.scarto)).toBe(0);
    }
  });

  it("l'arretrato dei RID non finisce in quello delle Ri.Ba.", async () => {
    const r = await leggi();
    // 777 + le due da 500 ambigue + le due rate da 97,60 di giugno e luglio.
    expect(Number(r["rid:senza_distinta"].importo_nostro)).toBe(1972.2);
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

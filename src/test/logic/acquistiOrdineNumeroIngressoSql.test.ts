// Le migrazioni 20290711100000 (l'ordine dal numero citato, con i conflitti) e 20290711200000 (la
// continuità all'ingresso: buchi di numerazione, conteggio per mese, fatture non registrabili).
// Database vero (PGlite), nessuna chiamata AI.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leggiRiferimentiFattura } from "../../../shared/acquisti/riferimentiFattura.ts";

const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
const [AZ, ALTRA, FORN, FORN2] = [1, 2, 3, 4].map(id);
let db: PGlite;

/** Un XML con i blocchi DatiOrdineAcquisto, come li scrive un gestionale vero. */
const xmlOrdini = (
  ordini: Array<{ numero: string; data?: string; numItem?: string; righe?: number[] }>,
) =>
  `<p:FatturaElettronica xmlns:p="x"><FatturaElettronicaBody><DatiGenerali>${ordini
    .map(
      (o) =>
        `<DatiOrdineAcquisto><IdDocumento>${o.numero}</IdDocumento>` +
        (o.data ? `<Data>${o.data}</Data>` : "") +
        (o.numItem ? `<NumItem>${o.numItem}</NumItem>` : "") +
        (o.righe ?? []).map((r) => `<RiferimentoNumeroLinea>${r}</RiferimentoNumeroLinea>`).join("") +
        `</DatiOrdineAcquisto>`,
    )
    .join("")}</DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>`;

async function ordine(
  n: number,
  numero: string,
  over: { company?: string; fornitore?: string; stato?: string; emesso?: string; totale?: number } = {},
) {
  await db.query(
    `insert into purchase_orders(id, company_id, supplier_id, oda_number, status, issue_date, total, subtotal)
     values ($1,$2,$3,$4,$5,$6,$7,$7)`,
    [
      id(n),
      over.company ?? AZ,
      over.fornitore ?? FORN,
      numero,
      over.stato ?? "inviato",
      over.emesso ?? "2026-10-01",
      over.totale ?? 1000,
    ],
  );
}

async function fattura(
  n: number,
  xml: string | null,
  over: { company?: string; fornitore?: string | null; tipo?: string; totale?: number; data?: string; numero?: string; note?: string | null } = {},
) {
  await db.query(
    `insert into fatture_ricevute(id, company_id, fornitore_id, tipo_documento, xml_raw, righe,
       totale_documento, imponibile_totale, data_fattura, numero_fattura, note)
     values ($1,$2,$3,$4,$5,'[]',$6,$6,$7,$8,$9)`,
    [
      id(n),
      over.company ?? AZ,
      over.fornitore === undefined ? FORN : over.fornitore,
      over.tipo ?? "TD01",
      xml,
      over.totale ?? 7777,
      over.data ?? "2026-11-10",
      over.numero ?? `F-${n}`,
      over.note ?? null,
    ],
  );
}

const esiti = async (fatt: number) =>
  (
    await db.query<{ riferimento: string; esito: string; oda_numero: string | null; righe: number[] | null; num_item: string | null }>(
      `select riferimento, esito, oda_numero, righe, num_item from acquisti_ordini_dal_numero($1) order by riferimento`,
      [id(fatt)],
    )
  ).rows;

const traccia = async () =>
  (
    await db.query<{ regola: string; stato: string; esito: string; percorso: unknown; da_riga: string | null; a_riga: string | null }>(
      `select regola, stato, esito, percorso, da_riga, a_riga from acquisti_collegamenti order by created_at, a_id`,
    )
  ).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role', coalesce(nullif(current_setting('test.role',true),''),'authenticated'))$$;
    create function utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
    create function e_super_admin_dentro(c uuid) returns boolean language sql stable as $$select false$$;
    create function utente_sola_lettura(c uuid) returns boolean language sql stable as $$select false$$;
    create function aziende_con_permesso(p text) returns uuid[] language sql stable as $$select case when p='can_manage_purchasing' and auth.uid() is not null then array[nullif(current_setting('test.company',true),'')::uuid] else '{}'::uuid[] end$$;
    create function e_nota_credito_ricevuta(p text) returns boolean language sql immutable as $$select coalesce(p,'') in ('TD04','TD08')$$;
    create function e_autofattura_ricevuta(p text) returns boolean language sql immutable as $$select false$$;
    create function importo_legame_mezzo(a numeric, n integer, t numeric, nota boolean) returns numeric language sql immutable as $$select a$$;
    -- I guardiani dei permessi, pilotati dalle impostazioni della sessione come in produzione.
    create function ai_is_service_role() returns boolean language sql stable as $$select coalesce(current_setting('test.role',true),'')='service_role'$$;
    create function puo_vedere_costi(c uuid) returns boolean language sql stable as $$select auth.uid() is not null and c = nullif(current_setting('test.company',true),'')::uuid$$;
    create type app_role as enum ('super_admin','admin','user');
    create function has_role(u uuid, r app_role) returns boolean language sql stable as $$select false$$;
    create table companies(id uuid primary key, name text);
    create table mezzi(id uuid primary key, company_id uuid, targa text, matricola text, deleted_at timestamptz);
    create table fatture_ricevute(id uuid primary key, company_id uuid, fornitore_id uuid, tipo_documento text,
      xml_raw text, righe jsonb, imponibile_totale numeric, data_fattura date, numero_fattura text, note text,
      cedente_piva text, cedente_cf text, cedente_ragione_sociale text, totale_documento numeric,
      purchase_order_id uuid, aggancio_oda_manuale boolean default false, stato text, company_cost_id uuid,
      order_id_suggerito uuid, updated_at timestamptz);
    create table suppliers(id uuid primary key, company_id uuid, name text, vat_number text, fiscal_code text);
    create table purchase_orders(id uuid primary key, company_id uuid, supplier_id uuid, oda_number text,
      status text, total numeric, subtotal numeric, issue_date date);
    create table fattura_ricevuta_ordini(fattura_id uuid, purchase_order_id uuid);
    create function partner_tax_key(v text) returns text language sql immutable as $$
      select case when x ~ '^IT[0-9]{11}$' then substr(x,3) else x end from (select regexp_replace(upper(coalesce(v,'')), '[^A-Z0-9]', '', 'g') x) s $$;
    create function collega_fattura_a_ordini(p_fattura_id uuid, p_quote jsonb) returns jsonb language sql as $$
      update fatture_ricevute set purchase_order_id = (p_quote->0->>'purchase_order_id')::uuid, aggancio_oda_manuale = true where id = p_fattura_id
      returning jsonb_build_object('ordini', jsonb_array_length(p_quote)) $$;
    create table fattura_ricevuta_mezzi(id uuid primary key default gen_random_uuid(), company_id uuid, fattura_ricevuta_id uuid, mezzo_id uuid, importo numeric, origine text, created_by uuid, unique(fattura_ricevuta_id, mezzo_id));
    create table ddt_ricezione(id uuid primary key default gen_random_uuid(), company_id uuid, supplier_id uuid, numero_ddt text, data_ricezione date);
    create table fattura_ddt(id uuid primary key default gen_random_uuid(), company_id uuid, fattura_ricevuta_id uuid, numero_ddt text, data_ddt date, ddt_ricezione_id uuid, origine text, created_by uuid, created_at timestamptz default clock_timestamp());
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table company_governance_settings(company_id uuid primary key);
    create table invoices(id uuid primary key, company_id uuid);
    create table scadenze(id uuid primary key, company_id uuid);
    create table order_installments(id uuid primary key, order_id uuid);
    create table company_costs(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid,
      allocations jsonb default '[]', quota_magazzino numeric, purchase_order_id uuid, updated_at timestamptz);
    create function user_can_access_company(c uuid) returns boolean language sql stable as $$select c=nullif(current_setting('test.company',true),'')::uuid$$;
    create function get_my_company_id() returns uuid language sql stable as $$select nullif(current_setting('test.company',true),'')::uuid$$;
    create function puo_vedere_documenti_fornitore() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create function puo_registrare_costi(c uuid) returns boolean language sql stable as $$select auth.uid() is not null and c = nullif(current_setting('test.company',true),'')::uuid$$;
    create unique index fattura_ddt_unico on fattura_ddt(fattura_ricevuta_id, numero_ddt, coalesce(data_ddt, '0001-01-01'::date));
  `);
  await db.query(`insert into companies values ($1,'Azienda'),($2,'Altra')`, [AZ, ALTRA]);
  await db.query(`insert into suppliers values ($1,$3,'FORNITORE UNO'),($2,$3,'FORNITORE DUE')`, [FORN, FORN2, AZ]);
  const mig = (f: string) => db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  await mig("20290404210000_acquisti_collegamenti_traccia.sql");
  await mig("20290404220000_acquisti_collegamento_registra.sql");
  await mig("20290404240000_collegamento_automatico_interruttore.sql");
  await mig("20290404260000_acquisti_tipi_tesoreria.sql");
  await db.exec(`create function aggancia_fattura_a_oda() returns trigger language plpgsql as $$ begin return new; end $$;`);
  await mig("20290404300000_acquisti_ordine_da_importo.sql");
  await mig("20290404301000_aggancia_fattura_a_oda_definer.sql");
  await mig("20290404309000_acquisti_ordini_revisione.sql");
  // Le due migrazioni in prova.
  await mig("20290711100000_acquisti_ordine_dal_numero_citato.sql");
  await mig("20290711200000_acquisti_continuita_ingresso.sql");
}, 90_000);
afterAll(async () => db?.close());

beforeEach(async () => {
  await db.exec(`truncate acquisti_collegamenti, acquisti_collegamenti_storia, fatture_ricevute,
    purchase_orders, company_governance_settings, fattura_ricevuta_ordini, company_costs cascade;
    select set_config('test.user','',false), set_config('test.role','service_role',false);`);
  await db.query(`select set_config('test.company', $1, false)`, [AZ]);
  // I casi provano le regole con l'interruttore ACCESO; quelli a interruttore spento lo dicono.
  await db.query(`insert into company_governance_settings(company_id, collegamento_automatico) values ($1,true),($2,true)`, [AZ, ALTRA]);
});

describe("i riferimenti d'ordine letti dall'XML: SQL uguale al TypeScript", () => {
  const casi: Array<Array<{ numero: string; data?: string; numItem?: string; righe?: number[] }>> = [
    [{ numero: "ODA-2026-0056", data: "2026-10-01", numItem: "3", righe: [1, 2] }],
    [{ numero: "ODA 39/2026" }, { numero: "NO.ORD." }, { numero: "." }],
    [{ numero: "5105", data: "2025-03-04", righe: [7] }],
    [{ numero: "MARIO ROSSI" }],
    [{ numero: "ODA-2026-0060", righe: [1] }, { numero: "ODA-2026-0060", righe: [2, 3] }],
  ];
  it.each(casi.map((c, i) => [i, c] as const))("caso %i", async (_i, ordini) => {
    const xml = xmlOrdini(ordini);
    const ts = leggiRiferimentiFattura(xml).ordini.map((o) => ({
      testo: o.testo,
      chiave: o.numero?.chiave ?? null,
      serie: o.numero?.serie ?? null,
      num_item: o.numItem,
      righe: o.righe,
    }));
    const { rows } = await db.query<{ testo: string; chiave: string | null; serie: string | null; num_item: string | null; righe: number[] }>(
      `select testo, chiave, serie, num_item, righe from acquisti_ordini_citati_righe($1)`,
      [xml],
    );
    expect(rows.map((r) => ({ ...r, righe: r.righe ?? [] }))).toEqual(ts);
  });

  it("l'anno viene dalla Data del blocco quando il numero non lo porta", async () => {
    const { rows } = await db.query<{ anno: number | null }>(
      `select anno from acquisti_ordini_citati_righe($1)`,
      [xmlOrdini([{ numero: "5105", data: "2025-03-04" }])],
    );
    expect(rows[0].anno).toBe(2025);
  });
});

describe("l'ordine dal numero citato, senza guardare l'importo", () => {
  it("numero + fornitore + anno: collegato, con il percorso e le righe della fattura", async () => {
    await ordine(10, "ODA-2026-0056");
    // Importo della fattura diverso da quello dell'ordine: la regola per importo non lo troverebbe.
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056", data: "2026-10-01", numItem: "3", righe: [1, 2] }]), { totale: 3883.26 });
    expect(await esiti(20)).toEqual([
      { riferimento: "ODA-2026-0056", esito: "collegamento", oda_numero: "ODA-2026-0056", righe: [1, 2], num_item: "3" },
    ]);
    const t = await traccia();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ regola: "oda_numero_citato", stato: "collegato", esito: "automatico", da_riga: "1,2", a_riga: "3" });
    expect((t[0].percorso as { passi: string[] }).passi).toEqual(["righe 1, 2", "ordine ODA-2026-0056", "riga 3 dell'ordine"]);
  });

  it("lo stesso numero su un ordine di un ALTRO fornitore è un conflitto, non un abbinamento", async () => {
    await ordine(10, "ODA-2026-0056", { fornitore: FORN2 });
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    const e = await esiti(20);
    expect(e[0].esito).toBe("conflitto");
    expect(e[0].oda_numero).toBeNull();
    expect(await traccia()).toEqual([]);
    const { rows } = await db.query<{ riferimento: string; motivo: string }>(
      `select riferimento, motivo from acquisti_ordini_citati_conflitti($1)`,
      [AZ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].motivo).toContain("FORNITORE DUE");
  });

  it("un ordine di un'altra azienda non è nemmeno candidato", async () => {
    await ordine(10, "ODA-2026-0056", { company: ALTRA });
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    expect((await esiti(20))[0].esito).toBe("nessuno");
    expect(await traccia()).toEqual([]);
  });

  it("stesso numero, anno diverso: un altro ordine, nessun collegamento", async () => {
    await ordine(10, "39/2025", { emesso: "2025-05-05" });
    await fattura(20, xmlOrdini([{ numero: "39/2026" }]));
    expect((await esiti(20))[0].esito).toBe("nessuno");
  });

  it("un ordine annullato non si aggancia da solo", async () => {
    await ordine(10, "ODA-2026-0044", { stato: "annullato" });
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0044" }]));
    expect((await esiti(20))[0].esito).toBe("nessuno");
    expect(await traccia()).toEqual([]);
  });

  it("fatturazione parziale: due fatture sullo stesso ordine si collegano entrambe", async () => {
    await ordine(10, "ODA-2026-0060", { totale: 122 });
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0060", righe: [1] }]), { totale: 109.8 });
    await fattura(21, xmlOrdini([{ numero: "ODA-2026-0060", righe: [1] }]), { totale: 58.56 });
    const t = await traccia();
    expect(t).toHaveLength(2);
    expect(t.every((r) => r.regola === "oda_numero_citato" && r.stato === "collegato")).toBe(true);
  });

  it("riferimenti che non identificano niente («NO.ORD.», «.», un nome): ignorati", async () => {
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "NO.ORD." }, { numero: "." }, { numero: "MARIO ROSSI" }]));
    expect(await esiti(20)).toEqual([]);
    expect(await traccia()).toEqual([]);
  });

  it("senza fornitore il numero non vale niente: si aspetta che il fornitore arrivi", async () => {
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]), { fornitore: null });
    expect(await esiti(20)).toEqual([]);
    expect(await traccia()).toEqual([]);
    // Il fornitore arriva dopo (trigger del cedente, o fornitore creato dalle fatture): ora si aggancia.
    await db.query(`update fatture_ricevute set fornitore_id = $2 where id = $1`, [id(20), FORN]);
    expect(await traccia()).toHaveLength(1);
  });

  it("una nota di credito non consuma un ordine", async () => {
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]), { tipo: "TD04" });
    expect(await esiti(20)).toEqual([]);
    expect(await traccia()).toEqual([]);
  });

  it("a interruttore spento nasce una proposta, non un collegamento", async () => {
    await db.query(`update company_governance_settings set collegamento_automatico = false where company_id = $1`, [AZ]);
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    expect(await traccia()).toMatchObject([{ regola: "oda_numero_citato", stato: "proposto", esito: "proposta" }]);
  });

  it("un collegamento che una persona ha rifiutato non si rifà", async () => {
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    const { rows } = await db.query<{ id: string }>(`select id from acquisti_collegamenti`);
    await db.query(`update acquisti_collegamenti set stato = 'rifiutato' where id = $1`, [rows[0].id]);
    // Un nuovo giro (il fornitore riscritto) non deve riaprire la questione.
    await db.query(`update fatture_ricevute set fornitore_id = $2 where id = $1`, [id(20), FORN]);
    const t = await traccia();
    expect(t).toHaveLength(1);
    expect(t[0].stato).toBe("rifiutato");
  });

  it("idempotente: due giri, un collegamento solo", async () => {
    await ordine(10, "ODA-2026-0056");
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    await db.query(`select acquisti_ordine_dal_numero_registra($1)`, [id(20)]);
    expect(await traccia()).toHaveLength(1);
  });

  it("l'anteprima non scrive e dice se l'importo coincideva", async () => {
    await ordine(10, "ODA-2026-0056", { totale: 1000 });
    await db.exec(`drop trigger trg_fatture_ricevute_ordine_dal_numero on fatture_ricevute`);
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]), { totale: 3883.26 });
    await db.query(`select set_config('test.role','authenticated',false), set_config('test.user',$1,false)`, [id(9)]);
    const { rows } = await db.query<{ importo_coincide: boolean; gia_agganciata: boolean | null }>(
      `select importo_coincide, gia_agganciata from acquisti_ordine_dal_numero_anteprima($1)`,
      [AZ],
    );
    expect(rows).toEqual([{ importo_coincide: false, gia_agganciata: null }]);
    expect(await traccia()).toEqual([]);
    await db.exec(`create trigger trg_fatture_ricevute_ordine_dal_numero
      after insert or update of xml_raw, fornitore_id on fatture_ricevute
      for each row execute function acquisti_traccia_ordine_dal_numero()`);
  });

  it("chi non vede i costi non vede né conflitti né anteprima", async () => {
    await ordine(10, "ODA-2026-0056", { fornitore: FORN2 });
    await fattura(20, xmlOrdini([{ numero: "ODA-2026-0056" }]));
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','',false)`);
    expect((await db.query(`select * from acquisti_ordini_citati_conflitti($1)`, [AZ])).rows).toEqual([]);
    expect((await db.query(`select * from acquisti_ordine_dal_numero_anteprima($1)`, [AZ])).rows).toEqual([]);
  });
});

describe("la continuità all'ingresso", () => {
  /** Fatture numerate, tutte dello stesso fornitore e anno. */
  async function numerate(numeri: number[], over: Parameters<typeof fattura>[2] = {}) {
    for (const n of numeri) await fattura(100 + n, null, { ...over, numero: String(n), data: "2026-05-10" });
  }
  const buchi = async () =>
    (
      await db.query<{ da: string; a: string; mancanti: number }>(
        `select da, a, mancanti from acquisti_numerazione_buchi($1) order by da`,
        [AZ],
      )
    ).rows.map((r) => ({ da: Number(r.da), a: Number(r.a), mancanti: r.mancanti }));

  it("numerazione densa con un buco piccolo: si segnala («1180, 1181, 1183»)", async () => {
    await numerate([1178, 1179, 1180, 1181, 1183, 1184]);
    expect(await buchi()).toEqual([{ da: 1182, a: 1182, mancanti: 1 }]);
  });

  it("un salto grande non si segnala: è il fornitore che ha fatturato a qualcun altro", async () => {
    await numerate([1180, 1181, 1182, 1183, 1184, 1250]);
    expect(await buchi()).toEqual([]);
  });

  it("meno di 5 fatture non sono una sequenza", async () => {
    await numerate([10, 11, 13]);
    expect(await buchi()).toEqual([]);
  });

  it("numerazione sparsa (il fornitore fattura a molti): nessun avviso, per non gridare al lupo", async () => {
    await numerate([10, 14, 19, 25, 31, 32]);
    expect(await buchi()).toEqual([]);
  });

  it("chi numera per serie resta fuori di proposito: «FATT-12/2026» non si confronta con «13»", async () => {
    for (const n of ["FATT-10/2026", "FATT-11/2026", "FATT-13/2026", "FATT-14/2026", "FATT-15/2026", "FATT-16/2026"])
      await fattura(200 + n.length + n.charCodeAt(6), null, { numero: n, data: "2026-05-10" });
    expect(await buchi()).toEqual([]);
  });

  it("due fornitori non si mescolano: ognuno ha la sua sequenza", async () => {
    await numerate([10, 11, 12, 13, 15, 16]);
    await numerate([20, 21, 22, 23, 24, 25], { fornitore: FORN2 });
    expect(await buchi()).toEqual([{ da: 14, a: 14, mancanti: 1 }]);
  });

  it("la stessa fattura caricata due volte non è un passo", async () => {
    await numerate([10, 11, 12, 13, 14, 15]);
    await fattura(999, null, { numero: "12", data: "2026-05-10" });
    expect(await buchi()).toEqual([]);
  });

  it("le fatture non registrabili si contano: importo a zero e XML non letto", async () => {
    await fattura(20, null, { totale: 0, numero: "ZERO-1" });
    await fattura(21, null, { numero: "RISERVA-1", note: "Dati incompleti (XML illeggibile): controlla fornitore, numero e importi." });
    await fattura(22, null, { totale: 500, numero: "NORMALE" });
    const { rows } = await db.query<{ motivo: string }>(
      `select motivo from acquisti_fatture_non_registrabili($1) order by motivo`,
      [AZ],
    );
    expect(rows.map((r) => r.motivo)).toEqual(["importo_zero", "xml_non_letto"]);
  });

  it("una fattura già contabilizzata non è più «non registrabile»", async () => {
    await fattura(20, null, { totale: 0, numero: "ZERO-1" });
    await db.query(`insert into company_costs(id, company_id) values ($1,$2)`, [id(50), AZ]);
    await db.query(`update fatture_ricevute set company_cost_id = $2 where id = $1`, [id(20), id(50)]);
    expect((await db.query(`select * from acquisti_fatture_non_registrabili($1)`, [AZ])).rows).toEqual([]);
  });

  it("il conteggio per mese confronta col mese prima", async () => {
    const oggi = new Date();
    const mese = (d: number) => {
      const x = new Date(Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth() - d, 15));
      return x.toISOString().slice(0, 10);
    };
    await fattura(20, null, { data: mese(0), numero: "A" });
    await fattura(21, null, { data: mese(0), numero: "B" });
    await fattura(22, null, { data: mese(1), numero: "C" });
    const { rows } = await db.query<{ q: unknown }>(`select acquisti_quadratura_ingresso($1) q`, [AZ]);
    expect((rows[0].q as { arrivate_questo_mese: { quante: number; mese_precedente: number } }).arrivate_questo_mese)
      .toEqual({ quante: 2, mese_precedente: 1 });
  });

  it("la quadratura ha la forma di scadenzario_quadratura e conta tutto", async () => {
    await numerate([1180, 1181, 1182, 1183, 1185, 1186]);
    await fattura(20, null, { totale: 0, numero: "ZERO-1" });
    await fattura(21, null, { numero: "RISERVA-1", note: "Dati incompleti (firma non valida): controlla." });
    await ordine(10, "ODA-2026-0056", { fornitore: FORN2 });
    await fattura(22, xmlOrdini([{ numero: "ODA-2026-0056" }]), { numero: "CONFLITTO" });
    const { rows } = await db.query<{ q: Record<string, { quante: number }> }>(`select acquisti_quadratura_ingresso($1) q`, [AZ]);
    const q = rows[0].q;
    expect(q.buchi_numerazione).toEqual({ quante: 1, numeri_mancanti: 1 });
    expect(q.fatture_importo_zero.quante).toBe(1);
    expect(q.fatture_xml_non_letto.quante).toBe(1);
    expect(q.ordini_citati_in_conflitto.quante).toBe(1);
  });

  it("chi non vede i costi non vede la quadratura", async () => {
    await numerate([1180, 1181, 1182, 1183, 1185, 1186]);
    await db.exec(`select set_config('test.role','authenticated',false), set_config('test.user','',false)`);
    const { rows } = await db.query<{ q: Record<string, { quante: number }> }>(`select acquisti_quadratura_ingresso($1) q`, [AZ]);
    expect(rows[0].q.buchi_numerazione.quante).toBe(0);
    expect((await db.query(`select * from acquisti_numerazione_buchi($1)`, [AZ])).rows).toEqual([]);
  });

  it("l'isolamento fra aziende: i buchi di un'altra azienda non si vedono", async () => {
    await numerate([1180, 1181, 1182, 1183, 1185, 1186], { company: ALTRA });
    expect(await buchi()).toEqual([]);
  });
});

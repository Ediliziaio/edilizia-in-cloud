/**
 * LIPE e Silvio (22/12/2026). «Registra protocollo» era senza ritorno: un protocollo sbagliato bloccava il trimestre.
 * E quattro strumenti di Silvio dicevano di fare un lavoro che non facevano. Funzioni vere, prese dalle migrazioni (PGlite).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { scadenzaLipe } from "@/lib/contabilita/lipeXml";

const leggi = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
/** Il testo di una funzione, com'è nella migrazione che l'ha scritta per ultima. */
const funzione = (file: string, nome: string, nuovo = nome) => {
  const sql = leggi(file), da = sql.indexOf(`FUNCTION ${nome}(`), segno = /AS (\$\w*\$)/.exec(sql.slice(da))![1];
  const inizio = sql.indexOf(segno, da) + segno.length;
  return `CREATE OR REPLACE ${sql.slice(da, sql.indexOf(segno, inizio) + segno.length).replace(nome, nuovo)};`;
};
const az = "a0000000-0000-4000-a000-000000000001", altra = "a0000000-0000-4000-a000-000000000002";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Lipe = { mese: string; stato: string; protocollo: string | null; inviata: boolean; tracce: Array<{ protocollo: string | null; motivo: string; annullato_da: string }> | null };
type Risposta = { ok: boolean; error?: string; user_message: string; warnings: string[]; periodi: Array<Record<string, unknown>>; righe: Array<Record<string, unknown>> } & Record<string, unknown>;

let db: PGlite;
const uno = async <T,>(sql: string) => Object.values((await db.query<Record<string, T>>(sql)).rows[0])[0];
const rifiuto = async (sql: string) => {
  try { await db.query(sql); } catch (e) { return `${(e as { code: string }).code} ${(e as Error).message}`; }
  throw new Error("Doveva essere rifiutato: " + sql);
};
const elenco = async (c = az) => (await db.query<Lipe>(`select to_char(period_start,'MM/YYYY') mese, status stato, ade_protocol_number protocollo, submitted_at is not null inviata,
  data_summary->'invii_annullati' tracce from fiscal_reports where company_id='${c}' order by period_start`)).rows;
const conferma = (mese: number, c = az) => db.query(`select liquidazione_iva_conferma('${c}',2025,${mese},'{}')`);
const invia = (protocollo: string) => db.query(`select liquidazione_iva_segna_inviata('${az}','2025-01-01','2025-03-31','${protocollo}')`);
const annulla = (motivo = "Protocollo di un altro trimestre", c = az, dal = "2025-01-01", al = "2025-03-31") => `select liquidazione_iva_annulla_invio('${c}','${dal}','${al}','${motivo}') n`;
const riapri = (mese: string) => `select liquidazione_iva_riapri(id) from fiscal_reports where company_id='${az}' and period_start='${mese}'`;
/** Come gira Silvio: ruolo di servizio, e transazione che rifiuta qualunque scrittura. */
const silvio = async (chiamata: string) => {
  await db.exec("begin transaction read only; set local role service_role; set local request.ruolo='service_role';");
  try { return await uno<Risposta>(`select silvio_tool_${chiamata}`); } finally { await db.exec("rollback"); }
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    grant usage on schema public, private, auth to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as 'select ''${id(1)}''::uuid';
    create function auth.role() returns text language sql stable as $$select current_setting('request.ruolo',true)$$;
    create table companies(id uuid primary key, contabilita_generale_attiva boolean);
    create table fiscalita_impostazioni_iva(company_id uuid, anno int, periodicita text);
    create table fiscal_reports(id uuid primary key default gen_random_uuid(), company_id uuid, report_type text, period_start date, period_end date, data_summary jsonb, status text,
      submitted_at timestamptz, ade_protocol_number text, updated_at timestamptz, unique(company_id,report_type,period_start));
    create table f24_entries(id uuid primary key default gen_random_uuid(), company_id uuid, anno int, mese int, tributo_code text, tributo_descrizione text, importo numeric, stato text,
      data_scadenza date, data_pagamento date, note text, pdf_url text, created_at timestamptz, updated_at timestamptz);
    create table fattura_allegati(company_id uuid, f24_entry_id uuid);
    create table contabilita_conti(id uuid primary key, company_id uuid, codice text, codice_standard text, natura text, voce_cee text);
    create table contabilita_scritture(id uuid primary key, company_id uuid, numero int, esercizio int, data_registrazione date, descrizione text, origine text, origine_id uuid, storno_di uuid);
    create table contabilita_righe(company_id uuid, scrittura_id uuid, conto_id uuid, dare numeric default 0, avere numeric default 0);
    create table contabilita_esercizi(company_id uuid, anno int, chiuso_il timestamptz, generato_il timestamptz, generato_esito jsonb);
    create table bank_accounts(id uuid primary key, company_id uuid, display_name text, account_name text, iban text, is_manual boolean, opening_balance numeric, current_balance numeric, is_active boolean);
    create table bank_transactions(account_id uuid, amount numeric, booking_date date, reconciliation_status text, chiuso_senza_documento timestamptz);
    create table prima_nota_entries(company_id uuid, direction text, amount numeric, entry_date date, bank_account_id uuid, bank_transaction_id uuid, conto_liquidita_id uuid, account_label text);
    create function private.contabilita_conto_anticipi(contabilita_conti) returns boolean language sql immutable as $$select ($1).voce_cee='C.II.5'$$;
    create function contabilita_puo_leggere(uuid) returns boolean language sql stable as 'select false';
    create function private.fisco_puo_scrivere(uuid) returns boolean language sql stable as $$select $1='${az}'::uuid and coalesce(current_setting('test.scrive',true),'si')='si'$$;
    create function e_amministratore_di(uuid) returns boolean language sql stable as 'select private.fisco_puo_scrivere($1)';
    create function user_can_access_company(uuid) returns boolean language sql stable as 'select private.fisco_puo_scrivere($1)';
    create function has_role(uuid,text) returns boolean language sql stable as 'select false';
    create function user_can_write_accountant_company(uuid) returns boolean language sql stable as 'select false';
    create function private.iva_puo_leggere(uuid) returns boolean language sql stable as $$select $1='${az}'::uuid$$;
    create function utente_sola_lettura(uuid) returns boolean language sql stable as $$select coalesce(current_setting('test.sola_lettura',true),'no')='si'$$;
    create function liquidazioni_iva_anno(p_company uuid, p_anno int) returns jsonb language plpgsql as $$ begin
      if private.fisco_puo_scrivere(p_company) is not true then raise exception 'Accesso negato' using errcode='42501'; end if; return '[]'; end $$;
    create function liquidazione_iva_righi(p_company uuid, p_anno int, p_periodo int, p_manuali jsonb) returns jsonb language sql as $$
      select jsonb_build_object('calcolabile',true,'mese',p_periodo,'etichetta','Mese '||p_periodo,'dal',make_date(p_anno,p_periodo,1),'al',(make_date(p_anno,p_periodo,1)+interval '1 month - 1 day')::date,
        'righi',jsonb_build_object('vp4',1000,'vp5',700,'vp14_debito',300,'vp14_credito',0)) $$;
    create function contabilita_storna_scrittura(uuid,date,text) returns void language plpgsql as $$ declare p_motivo text; s contabilita_scritture; begin
  IF btrim(coalesce(p_motivo, '')) = '' THEN return; end if; end $$;
    create function contabilita_verifica_provvisoria(uuid,integer) returns void language plpgsql as $$ declare p_revisione int; s record; begin
  IF p_revisione IS NOT NULL AND s.revisione <> p_revisione THEN return; end if; end $$;
    grant select on all tables in schema public to service_role;`);
  const festivi = leggi("20280905000001_cedolino_dalle_ore_reali_1_festivi_e_ore");
  await db.exec(festivi.slice(0, festivi.indexOf("COMMENT ON FUNCTION public.festivo_italiano")));
  await db.exec(funzione("20280905120000_f24_composto_dai_dati_veri", "public.giorno_lavorativo_successivo"));
  const finanza = leggi("20290423101000_finanza_liquidazione_f24");
  await db.exec(finanza.slice(0, finanza.indexOf("-- La scadenza finale")));
  // La forma di produzione: involucro pubblico e due copie interne, il cui numero cambia da un database all'altro.
  for (const copia of ["private.commercial_raw_rpc_77", "private.commercial_rls_rpc_77"]) await db.exec(funzione("20290714160000_liquidazione_iva_voci_prospetto", "public.liquidazione_iva_conferma", copia));
  await db.exec(`drop function public.liquidazione_iva_conferma(uuid,int,int,jsonb);
    create function public.liquidazione_iva_conferma(p_company uuid, p_anno int, p_periodo int, p_manuali jsonb default '{}') returns jsonb language sql as 'select private.commercial_raw_rpc_77($1,$2,$3,$4)';
    create table private.commercial_rpc_versions(signature text, original_definition text);
    insert into private.commercial_rpc_versions select 'liquidazione_iva_conferma(uuid,integer,integer,jsonb)', pg_get_functiondef('private.commercial_raw_rpc_77(uuid,int,int,jsonb)'::regprocedure);`);
  await db.exec(funzione("20290422213539_lipe_tracciato_e_registri", "public.liquidazione_iva_segna_inviata"));
  await db.exec(funzione("20290210130000_contabilita_genera_corretta", "public.contabilita_documento_registrato"));
  await db.exec(funzione("20290901260000_contabilita_quadratura_banca", "public.contabilita_quadratura_banca"));
  for (const f of ["private.cg_saldo_cassa_contanti", "private.cg_anticipi_fornitori_al"]) await db.exec(funzione("20290423105000_raccordo_cdg_contabilita", f));
  await db.exec(`begin; ${leggi("20291230120000_contabilita_banca_saldi_apertura")} commit;`);
}, 60000);
afterAll(() => db?.close());
beforeEach(async () => {
  await db.exec(`truncate companies, fiscalita_impostazioni_iva, fiscal_reports, f24_entries, contabilita_conti, contabilita_scritture, contabilita_righe, contabilita_esercizi, bank_accounts, bank_transactions;
    set test.scrive='si'; set test.sola_lettura='no'; insert into companies values('${az}',true),('${altra}',false);
    insert into fiscalita_impostazioni_iva values('${az}',2025,'mensile'),('${az}',2024,'trimestrale');`);
});

it("prima: il protocollo registrato non si toglieva più, e «Invia LIPE» di Silvio lo faceva da solo", async () => {
  for (const m of [1, 2, 3]) await conferma(m);
  await invia("SBAGLIATO");
  expect(await rifiuto(riapri("2025-03-01"))).toMatch(/già stato inviato: non si riapre/);
  expect(await rifiuto(`select liquidazione_iva_conferma('${az}',2025,3,'{}')`)).toMatch(/già stato inviato: non si riconferma/);
  expect(leggi("20260506094200_fiscal_reports_auto")).toMatch(/silvio_tool_invia_lipe_ade[\s\S]{0,900}status\s*=\s*'submitted'/);
});

describe("dopo", () => {
  beforeAll(async () => {
    for (let i = 0; i < 2; i++) await db.exec(`begin; ${leggi("20300115097000_lipe_annulla_invio_e_silvio_onesto")} commit;`); // si può rilanciare
  });

  describe("annulla invio", () => {
    beforeEach(async () => { for (const m of [1, 2, 3]) await conferma(m); await invia("SBAGLIATO"); });

    it("i periodi tornano confermati, il protocollo giusto si registra e la traccia resta", async () => {
      expect(await uno(annulla())).toBe(3);
      const traccia = { protocollo: "SBAGLIATO", motivo: "Protocollo di un altro trimestre", annullato_da: id(1) };
      expect(await elenco()).toEqual(["01", "02", "03"].map((m) => ({ mese: `${m}/2025`, stato: "reviewed_commercialista", protocollo: null as string | null, inviata: false, tracce: [expect.objectContaining(traccia)] })));
      expect(await uno("select sum((data_summary#>>'{righi,vp14_debito}')::numeric)::int from fiscal_reports")).toBe(900);
      await invia("GIUSTO");
      expect((await elenco()).map((r) => [r.stato, r.protocollo])).toEqual(Array(3).fill(["submitted", "GIUSTO"]));
      await db.query(annulla("Scartata: codice fiscale errato"));
      expect((await elenco())[0].tracce!.map((t) => [t.protocollo, t.motivo])).toEqual([["SBAGLIATO", "Protocollo di un altro trimestre"], ["GIUSTO", "Scartata: codice fiscale errato"]]);
    });

    it("dopo l'annullo un periodo si riapre e si riconferma senza perdere la traccia", async () => {
      await db.query(annulla());
      await db.query(riapri("2025-03-01"));
      expect((await elenco())[2].stato).toBe("draft");
      await conferma(3);
      const marzo = (await elenco())[2];
      expect([marzo.stato, marzo.tracce?.length]).toEqual(["reviewed_commercialista", 1]);
      // Un periodo che non ha mai avuto invii annullati non prende la chiave vuota.
      await conferma(4);
      expect((await elenco())[3].tracce).toBeNull();
      expect(await uno("select original_definition ~ 'invii_annullati' from private.commercial_rpc_versions")).toBe(true);
      expect(await uno("select pg_get_functiondef('private.commercial_rls_rpc_77(uuid,int,int,jsonb)'::regprocedure) ~ 'invii_annullati'")).toBe(true);
    });

    it("un periodo riaperto si rilegge con quello che c'era scritto a mano, finché non si riconferma", async () => {
      const riaperte = () => uno<Array<{ dal: string; al: string; manuali: object; invii_annullati: unknown[] }>>(`select liquidazioni_iva_riaperte('${az}',2025)`);
      await db.query(annulla());
      expect(await riaperte()).toEqual([]);
      await db.query(riapri("2025-03-01"));
      await db.query(`select liquidazione_iva_conferma('${az}',2025,3,'{"crediti_diversi":120.5,"versamento_banca":"Banca di prova"}')`);
      await db.query(riapri("2025-03-01"));
      expect(await riaperte()).toMatchObject([{ dal: "2025-03-01", al: "2025-03-31", manuali: { crediti_diversi: 120.5, versamento_banca: "Banca di prova" }, invii_annullati: [{ protocollo: "SBAGLIATO" }] }]);
      expect(await rifiuto(`select liquidazioni_iva_riaperte('${altra}',2025)`)).toMatch(/^42501 Accesso negato/);
      expect(await uno("select has_function_privilege('anon','liquidazioni_iva_riaperte(uuid,int)','execute')")).toBe(false);
      await conferma(3);
      expect(await riaperte()).toEqual([]);
    });

    it("anche una comunicazione scartata torna confermata; un periodo segnato inviato senza dati torna da confermare", async () => {
      await db.exec("update fiscal_reports set status='rejected_ade'; update fiscal_reports set data_summary=null, status='submitted' where period_start='2025-03-01'");
      await db.query(annulla());
      expect((await elenco()).map((r) => [r.stato, r.tracce?.length])).toEqual([["reviewed_commercialista", 1], ["reviewed_commercialista", 1], ["draft", 1]]);
      await conferma(3);
      expect((await elenco())[2]).toMatchObject({ stato: "reviewed_commercialista", tracce: [{ protocollo: "SBAGLIATO" }] });
    });

    it("lo fa solo chi scrive il fisco, col motivo, su un trimestre intero che è stato inviato", async () => {
      const prima = await elenco();
      expect(await rifiuto(annulla("Motivo valido", altra))).toMatch(/^42501 Accesso negato/);
      await db.exec("set test.scrive='no'");
      expect(await rifiuto(annulla())).toMatch(/^42501 Accesso negato/);
      await db.exec("set test.scrive='si'; set test.sola_lettura='si'");
      expect(await rifiuto(annulla())).toMatch(/^42501 Accesso in sola lettura/);
      await db.exec("set test.sola_lettura='no'");
      for (const motivo of ["", "  no  ", "x".repeat(301)]) expect(await rifiuto(annulla(motivo))).toMatch(/^22023 Scrivi perché/);
      expect(await rifiuto(annulla("Motivo valido", az, "2025-01-01", "2025-01-31"))).toMatch(/^22023 Seleziona un trimestre/);
      expect(await rifiuto(annulla("Motivo valido", az, "2025-02-01", "2025-04-30"))).toMatch(/^22023 Seleziona un trimestre/);
      expect(await rifiuto(annulla("Motivo valido", az, "2025-04-01", "2025-06-30"))).toMatch(/^22023 .*non c'è un invio da annullare/);
      expect(await elenco()).toEqual(prima);
      const firma = "public.liquidazione_iva_annulla_invio(uuid,date,date,text)";
      expect(await uno(`select array_agg(r order by r) from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'${firma}','execute')`)).toEqual(["authenticated", "service_role"]);
    });
  });

  describe("Silvio dice il vero e non scrive", () => {
    it("i quattro strumenti li chiama solo il server", async () => {
      expect(await uno(`select count(*)::int from pg_proc p, unnest(array['anon','authenticated']) r where p.proname ~ '^silvio_tool_|^silvio_importo$' and has_function_privilege(r, p.oid, 'execute')`)).toBe(0);
      expect(await uno("select count(*)::int from pg_proc where proname ~ '^silvio_tool_' and provolatile='s' and has_function_privilege('service_role', oid, 'execute')")).toBe(4);
    });

    it("«Invia LIPE» risponde che da qui non si trasmette", async () => {
      for (const m of [1, 2, 3]) await conferma(m);
      const r = await silvio(`invia_lipe_ade('${az}',(select id from fiscal_reports limit 1))`);
      expect(r).toMatchObject({ ok: false, error: "invio_non_disponibile", inviata: false });
      expect(r.user_message).toMatch(/non ho inviato niente all'Agenzia/);
      expect((await elenco()).every((x) => x.stato === "reviewed_commercialista")).toBe(true);
    });

    it("la LIPE: cosa manca, cosa è confermato e quando è stata inviata", async () => {
      const lipe = (anno: number, q: number, c = az) => silvio(`genera_lipe_trimestrale('${c}',${anno},${q})`);
      expect(await lipe(2025, 5)).toMatchObject({ ok: false, error: "trimestre_non_valido" });
      expect(await lipe(2023, 1)).toMatchObject({ ok: false, error: "impostazioni_iva_mancanti", user_message: expect.stringContaining("Per il 2023") });
      await conferma(1);
      await db.query(`insert into fiscal_reports(company_id,report_type,period_start,period_end,status) values('${az}','lipe','2025-02-01','2025-02-28','draft')`); // la riga vuota di prima
      let r = await lipe(2025, 1);
      expect(r.periodi).toEqual([{ periodo: "gennaio 2025", stato: "confermata", iva_vendite: 1000, iva_acquisti: 700, da_versare: 300, a_credito: 0 },
        { periodo: "febbraio 2025", stato: "da_confermare" }, { periodo: "marzo 2025", stato: "da_confermare" }]);
      expect(r).toMatchObject({ ok: true, inviata: false });
      expect(r.user_message).toMatch(/manca la conferma di febbraio 2025, marzo 2025\..* entro il 03\/06\/2025/);
      for (const m of [2, 3]) await conferma(m);
      expect((await lipe(2025, 1)).user_message).toMatch(/i periodi sono confermati\. .*Da qui non parte niente/);
      await invia("PROVA-1");
      r = await lipe(2025, 1);
      expect(r).toMatchObject({ inviata: true, user_message: "LIPE del 1° trimestre 2025: risulta già inviata, protocollo PROVA-1." });
      expect((await lipe(2024, 3)).periodi).toEqual([{ periodo: "3° trimestre 2024", stato: "da_confermare" }]);
    });

    it("la scadenza è quella della pagina, per dieci anni", async () => {
      await db.query(`insert into fiscalita_impostazioni_iva select '${az}', a, 'trimestrale' from generate_series(2026,2035) a`);
      for (let anno = 2026; anno <= 2035; anno++) for (const q of [1, 2, 3, 4]) expect([anno, q, (await silvio(`genera_lipe_trimestrale('${az}',${anno},${q})`)).scadenza]).toEqual([anno, q, scadenzaLipe(anno, q)]);
    });

    it("l'F24: legge il registro, arretrati compresi, senza annullati né altri mesi", async () => {
      expect(await silvio(`genera_f24_mese('${az}',2025,3)`)).toMatchObject({ ok: true, da_pagare: 0, righe: [], user_message: expect.stringMatching(/non c'è niente con scadenza entro il 31\/03\/2025.*da qui non si genera/) });
      const riga = (codice: string, importo: number, stato: string, scadenza: string, pagato: string | null = null, c = az) => db.query("insert into f24_entries(company_id,anno,mese,tributo_code,importo,stato,data_scadenza,data_pagamento) values($1,2025,2,$2,$3,$4,$5,$6)", [c, codice, importo, stato, scadenza, pagato]);
      await riga("6001", 306, "da_pagare", "2025-02-17");
      await riga("6002", 1316.5, "da_pagare", "2025-03-17");
      await riga("1001", 520, "pagato", "2025-03-17", "2025-03-14");
      await riga("1040", 99, "annullato", "2025-03-17");
      await riga("6003", 77, "da_pagare", "2025-04-16");
      await riga("6002", 55, "da_pagare", "2025-03-17", null, altra);
      const r = await silvio(`genera_f24_mese('${az}',2025,3)`);
      expect(r).toMatchObject({ da_pagare: 1622.5, righe_da_pagare: 2, scadute: 2, pagato_nel_mese: 520 });
      expect(r.righe.map((x) => x.tributo)).toEqual(["6001", "6002", "1001"]);
      expect(r.user_message).toContain("da pagare 1.622,50 € (righe 2, di cui 2 già scadute); pagati nel mese 520,00 €.");
      expect(await silvio(`genera_f24_mese('${az}',2025,13)`)).toMatchObject({ ok: false, error: "mese_non_valido" });
    });

    describe("quadrature", () => {
      const verifica = (dal = "2025-01-01", al = "2025-12-31", c = az) => silvio(`verifica_quadrature_contabili('${c}','${dal}','${al}')`);
      const scrittura = async (n: number, dare: number, avere: number, giorno = "2025-02-10", origine: string | null = null, origineId: string | null = null) => {
        await db.query("insert into contabilita_scritture values($1,$2,$3,2025,$4,'Prova',$5,$6,null)", [id(100 + n), az, n, giorno, origine, origineId]);
        await db.query("insert into contabilita_righe values($1,$2,$3,$4,0),($1,$2,$5,0,$6)", [az, id(100 + n), id(11), dare, id(12), avere]);
      };
      beforeEach(async () => {
        await db.exec(`insert into contabilita_conti values('${id(11)}','${az}','06.01','06.01','attivo','C.IV.1'),('${id(12)}','${az}','40.01','40.01','ricavo','A.1');
          insert into contabilita_esercizi values('${az}',2025,null,now(),'{"avvisi":[],"errori":[]}');
          insert into bank_accounts values('${id(21)}','${az}','Conto',null,null,true,0,null,true); insert into bank_transactions values('${id(21)}',1220,'2025-02-10','reconciled',null);`);
      });

      it("tutto a posto si dice solo quando i conti tornano", async () => {
        await scrittura(1, 1220, 1220);
        expect(await verifica()).toMatchObject({ ok: true, scritture: 1, dare: 1220, avere: 1220, quadra: true, warnings: [], banca: { differenza: 0 },
          user_message: "Periodo 01/01/2025 – 31/12/2025: una scrittura, Dare 1.220,00 € e Avere 1.220,00 €, in quadratura." });
      });
      it("contabilità spenta, periodo sbagliato e periodo vuoto non sono «tutto a posto»", async () => {
        expect(await verifica(undefined, undefined, altra)).toMatchObject({ ok: false, error: "contabilita_spenta" });
        expect(await verifica("2025-12-31", "2025-01-01")).toMatchObject({ ok: false, error: "periodo_non_valido" });
        expect(await verifica("2024-01-01", "2025-12-31")).toMatchObject({ ok: false, error: "periodo_non_valido" });
        expect(await verifica("2025-06-01", "2025-06-30")).toMatchObject({ ok: true, quadra: null, scritture: 0, user_message: expect.stringContaining("non ci sono scritture") });
      });
      it("dice la scrittura storta, quello che la generazione ha lasciato fuori, la liquidazione non registrata e la banca", async () => {
        await scrittura(1, 1220, 1220);
        await scrittura(2, 100, 90);
        await db.exec(`update contabilita_esercizi set generato_il='2025-03-01 10:00+01', generato_esito='{"avvisi":["Movimento da classificare","Altro"],"errori":["Fattura 7: aliquota sconosciuta"],"saltate_solo_testata":3}'`);
        await conferma(1);
        const r = await verifica();
        expect(r).toMatchObject({ quadra: false, scritture_non_quadrate: [{ numero: 2, dare: 100, avere: 90 }] });
        expect(r.user_message).toMatch(/2 scritture, .* NON in quadratura\. Cose da guardare: 7\.$/);
        expect(r.warnings).toEqual(["Una scrittura non quadra.", "2025: documenti non registrati per errore: 1. Il primo: Fattura 7: aliquota sconosciuta",
          "2025: fatture col solo totale, fuori dal giornale finché non si scrivono gli importi: 3.", "2025: registrazioni da guardare: 2. La prima: Movimento da classificare",
          "2025: le scritture non si aggiornano dal 01/03/2025.", "Liquidazioni IVA confermate e non ancora registrate in contabilità: 1.",
          "Al 31/12/2025 la banca in contabilità è 1.320,00 €, sui conti 1.220,00 €: differenza 100,00 €."]);
      });
      it("la liquidazione già nel giornale non è una mancanza, e un anno chiuso non si aggiorna più", async () => {
        await conferma(1);
        await scrittura(1, 1220, 1220, "2025-01-31", "liquidazione_iva", await uno<string>(`select md5('liquidazione-iva:${az}:2025-01-01:2025-01-31')::uuid::text`));
        await db.exec("update contabilita_esercizi set chiuso_il=now(), generato_il='2025-03-01'");
        expect((await verifica()).warnings).toEqual([]);
      });
    });
  });

  it("l'anno di partenza dei saldi si calcola una volta sola, e i numeri restano quelli", async () => {
    await db.exec(`insert into contabilita_conti values('${id(11)}','${az}','06.01','06.01','attivo','C.IV.1'),('${id(13)}','${az}','06.03','06.03','attivo','C.IV.3'),('${id(14)}','${az}','07.01','07.01','attivo','C.II.5');
      insert into contabilita_scritture select md5('s'||n)::uuid,'${az}',n,2024+n%2,make_date(2024+n%2,1,1)+n,'Prova',case when n=1 then 'apertura' end,null,null from generate_series(1,60) n;
      insert into contabilita_righe select '${az}', md5('s'||n)::uuid, c, n, 0 from generate_series(1,60) n, unnest(array['${id(11)}','${id(13)}','${id(14)}']::uuid[]) c;
      create sequence conta;
      alter function private.contabilita_anno_partenza(uuid,date) rename to anno_vero;
      create function private.contabilita_anno_partenza(p_company uuid,p_al date) returns integer language plpgsql stable as $$ begin perform nextval('public.conta'); return private.anno_vero(p_company,p_al); end $$;`);
    const misura = async () => {
      const esito: Array<[number, number]> = [];
      for (const s of [`(contabilita_quadratura_banca('${az}','2025-12-31')->>'contabile')::numeric`, `private.cg_saldo_cassa_contanti('${az}','2025-12-31')`, `private.cg_anticipi_fornitori_al('${az}','2025-12-31')`]) {
        await db.exec("select setval('conta',1,false); set request.ruolo='service_role'");
        esito.push([Number(await uno(`select ${s}`)), Number(await uno("select last_value - 1 + is_called::int from conta"))]);
      }
      return esito;
    };
    const prima = await misura();
    for (let i = 0; i < 2; i++) await db.exec(`begin; ${leggi("20300115098000_contabilita_anno_partenza_una_volta")} commit;`); // si può rilanciare
    const dopo = await misura();
    expect(dopo.map(([v]) => v)).toEqual(prima.map(([v]) => v));
    expect(prima.every(([v, n]) => v === 900 && n >= 30)).toBe(true); // solo i dispari: dal 2025, l'anno dell'apertura
    expect(dopo.map(([, n]) => n)).toEqual([1, 1, 1]);
  });
});

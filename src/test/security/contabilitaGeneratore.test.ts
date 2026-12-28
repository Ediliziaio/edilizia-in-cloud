/** Il giornale generato dai documenti, provato su PostgreSQL vero (PGlite) col corpo della produzione. */
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const az = id(1);
const MIGRAZIONE = "supabase/migrations/20300115093000_contabilita_generatore_conti_giusti.sql";
const CONTI: Record<string, [string, string]> = {
  "05.01": ["Crediti verso clienti", "attivo"], "05.10": ["IVA su acquisti", "attivo"], "05.11": ["Erario c/IVA a credito", "attivo"], "05.12": ["Crediti d'imposta", "attivo"],
  "06.01": ["Banca c/c", "attivo"], "06.02": ["Cassa contanti", "attivo"], "10.03": ["Altre riserve", "passivo"], "13.02": ["Finanziamenti", "passivo"],
  "13.04": ["Debiti verso fornitori", "passivo"], "13.10": ["IVA su vendite", "passivo"], "13.11": ["Erario c/IVA", "passivo"], "13.12": ["Erario c/ritenute", "passivo"],
  "13.13": ["Debiti per imposte", "passivo"], "13.20": ["Istituti previdenziali", "passivo"], "13.30": ["Debiti verso dipendenti", "passivo"], "13.31": ["Debiti diversi", "passivo"],
  "13.90": ["Partite da verificare", "passivo"], "20.01": ["Ricavi", "ricavo"], "20.04": ["Altri ricavi", "ricavo"], "20.05": ["Contributi", "ricavo"],
  "30.01": ["Materiali", "costo"], "30.02": ["Subappalti", "costo"], "30.03": ["Servizi e consulenze", "costo"], "30.04": ["Utenze", "costo"], "30.10": ["Stipendi", "costo"],
  "30.11": ["Oneri sociali", "costo"], "30.13": ["Trasporti", "costo"], "30.40": ["Oneri diversi", "costo"], "40.01": ["Proventi finanziari", "ricavo"], "40.02": ["Oneri finanziari", "costo"],
  "50.01": ["Imposte", "costo"],
};
type Esito = { errori: string[]; avvisi: string[]; riallineate: number };
type Movimento = { n: number; importo: number; data?: string; verso?: "uscita" | "entrata"; categoria?: string | null; testo?: string; altro?: Record<string, string | number | null> };

describe("contabilità: il giornale dai documenti", () => {
  const db = new PGlite();
  const q = async <T,>(sql: string) => (await db.query<T>(sql)).rows;
  const val = (v: string | number | null | undefined) => (v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);
  const metti = (tabella: string, r: Record<string, string | number | null>) =>
    db.exec(`insert into ${tabella}(${Object.keys(r).join(",")}) values(${Object.values(r).map(val).join(",")})`);
  const giro = async (anno = 2026) => (await q<{ v: Esito }>(`select contabilita_genera_da_documenti('${az}',${anno},null) v`))[0].v;
  const conta = () => q("select (select count(*)::int from contabilita_scritture) s, (select count(*)::int from contabilita_revisioni) r");
  /** Genera, pretende zero errori e che un secondo giro non tocchi più niente. */
  const genera = async (anno = 2026) => {
    const primo = await giro(anno);
    expect(primo.errori).toEqual([]);
    const prima = await conta();
    expect((await giro(anno)).riallineate).toBe(0);
    expect(await conta()).toEqual(prima);
    expect(await q("select coalesce(sum(dare),0)=coalesce(sum(avere),0) ok from contabilita_righe")).toEqual([{ ok: true }]);
    return primo;
  };
  /** Saldi per conto (dare meno avere), senza la banca. */
  const saldi = async (anno = 2026) => Object.fromEntries((await q<{ c: string; s: string }>(`select c.codice c, sum(r.dare-r.avere)::text s from contabilita_righe r
      join contabilita_scritture t on t.id=r.scrittura_id join contabilita_conti c on c.id=r.conto_id where t.esercizio=${anno} and c.codice<>'06.01'
      group by 1 having sum(r.dare-r.avere)<>0 order by 1`)).map((r) => [r.c, Number(r.s)]));
  const movimento = (m: Movimento) => metti("prima_nota_entries", { id: id(m.n), company_id: az, direction: m.verso ?? "uscita", amount: m.importo, entry_date: m.data ?? "2026-03-10",
    category: m.categoria === undefined ? "altro" : m.categoria, description: m.testo ?? "Movimento", account_label: "banca", ...m.altro });
  /** Un movimento di banca chiuso senza documento: la scelta della persona sta sulla banca, la prima nota dice «altro». */
  const chiuso = async (n: number, scelta: string, importo: number, verso: "uscita" | "entrata" = "uscita", testo = "Movimento bancario", conto = 90) => {
    await metti("bank_transactions", { id: id(n + 1000), company_id: az, account_id: id(conto), booking_date: "2026-03-10", amount: verso === "uscita" ? -importo : importo,
      category: scelta, chiuso_senza_documento: "nessun_costo", description: testo });
    await movimento({ n, importo, verso, testo, altro: { auto_source: "bank_alignment", bank_transaction_id: id(n + 1000) } });
  };
  const cedolino = (mese: number, anno = 2026) => metti("hr_cedolini", { id: id(500 + mese), company_id: az, anno, mese, lordo: 2000, contributi_dipendente: 190, ritenute_irpef: 310, netto: 1500, contributi_datore: 600, stato: "emesso" });
  const ricevuta = (n: number, r: Record<string, string | number | null> = {}) => metti("fatture_ricevute", { id: id(n), company_id: az, numero_fattura: `F-${n}`, data_fattura: "2026-02-10", tipo_documento: "TD01",
    stato: "contabilizzata", imponibile_totale: 1000, iva_totale: 220, totale_documento: 1220, cedente_ragione_sociale: "Fornitore", cedente_piva: `P${n}`, ...r });
  const f24 = (n: number, codice: string, importo: number, pagato: string | null, r: Record<string, string | number | null> = {}) => metti("f24_entries", { id: id(n), company_id: az, anno: 2026, mese: 2,
    tributo_code: codice, tributo_descrizione: codice, importo, stato: pagato ? "pagato" : "da_pagare", data_pagamento: pagato, ...r });

  beforeAll(async () => {
    for (const n of ["schema", "funzioni", "generatore"]) await db.exec(await readFile(`src/test/fixtures/contabilitaGeneratore/${n}.sql`, "utf8"));
    // In produzione il corpo sta in due copie, con i nomi dell'una e dell'altra, e un involucro lo chiama.
    await db.exec(`create table private.commercial_rpc_versions(signature text primary key, original_definition text);
      do $x$ declare d text := pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure); n text; r text;
      begin
        execute replace(d,'public.contabilita_genera_da_documenti(','private.commercial_raw_rpc_7(');
        r := replace(d,'public.contabilita_genera_da_documenti(','private.commercial_rls_rpc_7(');
        foreach n in array array['documento_registrato','storna_viva','inserisci_scrittura','data_utile','ruolo_tributo','rivedi_provvisoria'] loop
          r := replace(r,'public.contabilita_'||n||'(','private.contabilita_'||n||'('); end loop;
        execute r;
        -- Il registro in produzione è fermo a una versione precedente: qualche punto da correggere lì non c'è.
        insert into private.commercial_rpc_versions values('contabilita_genera_da_documenti(uuid,integer,uuid)', replace(d,'n_rif int := 0; v_banca_f24 numeric;','n_rif int := 0;'));
      end $x$;
      create or replace function public.contabilita_genera_da_documenti(p_company uuid, p_anno integer, p_solo uuid default null) returns jsonb language sql as $$ select private.commercial_raw_rpc_7(p_company,p_anno,p_solo) $$;`);
  }, 60000);
  afterAll(() => db.close());
  beforeEach(async () => {
    await db.exec(`do $$ declare t text; begin for t in select format('%I.%I',schemaname,tablename) from pg_tables where schemaname in ('public','private') and tablename not in ('commercial_rpc_versions') loop
      execute 'truncate '||t||' cascade'; end loop; end $$;`);
    await metti("companies", { id: az });
    await metti("private.paghe_fonti", { versione: 1, azienda: az, dal: "2020-01-01", fonte: "cedolini" });
    await metti("bank_accounts", { id: id(90), company_id: az, display_name: "Banca Uno" });
    let i = 100;
    for (const [codice, [descrizione, natura]] of Object.entries(CONTI))
      await metti("contabilita_conti", { id: id(i++), company_id: az, codice, codice_standard: codice, descrizione, natura });
  });

  describe("prima della correzione", () => {
    it("un'uscita senza categoria diventa un onere e la banca chiusa senza documento non entra", async () => {
      await movimento({ n: 10, importo: 500 });
      await chiuso(11, "Versamento soci", 800, "entrata");
      await giro();
      expect(await saldi()).toEqual({ "30.40": 500 });
    });
    it("la fattura del professionista cambia conto da sola al secondo giro", async () => {
      await ricevuta(20, { categoria_ai: "professionista" });
      await giro();
      expect(await saldi()).toMatchObject({ "30.03": 1000 });
      await giro();
      expect(await saldi()).toMatchObject({ "30.01": 1000 });
    });
  });

  describe("dopo la correzione", () => {
    beforeAll(async () => {
      const sql = await readFile(MIGRAZIONE, "utf8");
      await db.exec(`begin; ${sql} commit;`);
      await db.exec(`begin; ${sql} commit;`); // si può rilanciare
    }, 60000);

    it("le tre copie della funzione restano uguali, anche se quella del registro era rimasta indietro", async () => {
      const righe = await q<{ t: string }>(`select replace(prosrc,'private.contabilita_','public.contabilita_') t from pg_proc where proname like 'commercial_r%_rpc_7'
        union select replace(substring(original_definition from position('AS $function$' in original_definition)+13),'private.contabilita_','public.contabilita_') from private.commercial_rpc_versions`);
      expect(new Set(righe.map((r) => r.t.replace(/\s*\$function\$\s*$/, "").trim())).size).toBe(1);
      expect(righe[0].t).toContain("contabilita_generatore_2212");
      const [{ d }] = await q<{ d: string }>(`select original_definition d from private.commercial_rpc_versions`);
      expect(d).toMatch(/^CREATE OR REPLACE FUNCTION public\.contabilita_genera_da_documenti\(/);
      await db.exec(`begin; ${d}; rollback;`); // è ancora una definizione che si può rieseguire
    });

    it("quello che non si sa cosa sia si guarda; le spese della banca si riconoscono", async () => {
      await movimento({ n: 10, importo: 5000, testo: "PAGAM.DIVERSI" });
      await movimento({ n: 11, importo: 12, testo: "COMMISSIONI SU BONIFICO" });
      await movimento({ n: 12, importo: 30, testo: "Canone mensile conto corrente", categoria: null });
      await movimento({ n: 13, importo: 100, categoria: "utenze", testo: "Bolletta luce" });
      const { avvisi } = await genera();
      expect(await saldi()).toEqual({ "13.90": 5000, "30.04": 100, "40.02": 42 });
      expect(avvisi).toEqual([expect.stringContaining("(5.000,00 €, «PAGAM.DIVERSI»)")]);
    });
    it("quando sono tanti l'avviso è uno solo, con il totale", async () => {
      for (let n = 10; n < 18; n++) await movimento({ n, importo: 1000 });
      const { avvisi } = await genera();
      expect(avvisi).toEqual([expect.stringMatching(/^8 uscite .* 8\.000,00 € in tutto/)]);
    });
    // «Aggiorna adesso» non scriveva l'esito: un avviso appena sistemato restava in pagina fino al giro automatico.
    it("ogni aggiornamento lascia scritto com'è andata; quello di un documento solo no", async () => {
      await movimento({ n: 10, importo: 500, testo: "PAGAM.DIVERSI" });
      const primo = await genera();
      const letto = async () => (await q<{ e: Esito; il: string }>(`select generato_esito e, generato_il::text il from contabilita_esercizi where company_id='${az}' and anno=2026`))[0];
      expect((await letto()).e.avvisi).toEqual(primo.avvisi);
      await db.exec(`update prima_nota_entries set category='utenze'`);
      await db.query(`select contabilita_genera_da_documenti('${az}',2026,'${id(999)}')`);
      expect((await letto()).e.avvisi).toHaveLength(1);
      await genera();
      expect((await letto()).e.avvisi).toEqual([]);
    });
    it("corretta o tolta da una persona, non avvisa più e resta com'è", async () => {
      await movimento({ n: 10, importo: 500 });
      await giro();
      await db.exec(`update contabilita_righe set conto_id=(select id from contabilita_conti where codice='30.04') where conto_id=(select id from contabilita_conti where codice='13.90'); update contabilita_scritture set a_mano=true`);
      expect((await genera()).avvisi).toEqual([]);
      await db.exec(`insert into contabilita_esercizi(company_id,anno,stampato_fino_al) values('${az}',2026,'2026-06-30') on conflict(company_id,anno) do update set stampato_fino_al=excluded.stampato_fino_al`);
      await genera(); // anche dopo la stampa definitiva
      expect(await saldi()).toEqual({ "30.04": 500 });
    });

    it("la banca chiusa senza documento entra col significato scelto da chi l'ha chiusa", async () => {
      await chiuso(10, "Versamento soci", 800, "entrata");
      await chiuso(11, "Finanziamento", 5000, "entrata");
      await chiuso(12, "Contributo", 300, "entrata");
      await chiuso(13, "Bancario", 7, "entrata", "Interessi attivi");
      await chiuso(14, "Altra entrata", 40, "entrata");
      await chiuso(15, "Prelievo", 200);
      await chiuso(16, "Versamento contanti", 50, "entrata");
      await chiuso(17, "Stipendi", 1500);
      await chiuso(18, "Finanziamento", 90, "uscita", "Rata finanziamento");
      await chiuso(19, "Finanziamento", 250, "uscita", "SDD Alba Leasing canone");
      await chiuso(20, "Tasse & Tributi", 60, "uscita", "Pagamento IVA");
      await genera();
      expect(await saldi()).toEqual({ "06.02": 150, "10.03": -800, "13.02": -4910, "13.11": 60, "13.90": 210, "20.05": -300, "30.10": 1500, "40.01": -7 });
    });
    it("il riflesso di un movimento abbinato a un documento resta fuori, e la chiusura annullata esce", async () => {
      await chiuso(10, "Versamento soci", 800, "entrata");
      await movimento({ n: 11, importo: 999, categoria: "fornitore", altro: { auto_source: "bank_alignment" } });
      await genera();
      expect(await saldi()).toEqual({ "10.03": -800 });
      await db.exec("update bank_transactions set chiuso_senza_documento=null");
      await genera();
      expect(await saldi()).toEqual({});
    });

    it("mutuo: la quota capitale chiude il debito, gli interessi sono oneri, la rata mista si guarda", async () => {
      await movimento({ n: 10, importo: 900, categoria: "finanziamento", testo: "Quota capitale · rata mutuo capitale e interessi" });
      await movimento({ n: 11, importo: 100, categoria: "finanziamento", testo: "Interessi mutuo marzo" });
      await movimento({ n: 12, importo: 700, categoria: "finanziamento", testo: "Rata mutuo capitale 600 interessi 100" });
      await movimento({ n: 13, importo: 300, categoria: "finanziamento", testo: "Rimborso prestito" });
      await genera();
      expect(await saldi()).toEqual({ "13.02": 1200, "13.90": 700, "40.02": 100 });
    });

    it("stipendi e contributi pagati come costi chiudono i cedolini, mese per mese", async () => {
      const costo = async (n: number, nome: string, categoria: string, importo: number, data: string) => {
        await metti("company_costs", { id: id(n + 300), company_id: az, name: nome, category: categoria, amount: importo });
        await movimento({ n, importo, data, categoria: "costo", testo: nome, altro: { cost_id: id(n + 300) } });
      };
      await cedolino(2);
      await costo(10, "Stipendi febbraio 2026", "Stipendi", 1500, "2026-03-10");
      await costo(11, "Contributi INPS", "Contributi", 790, "2026-03-16");
      await costo(12, "Stipendi maggio", "Stipendi", 1400, "2026-06-10"); // maggio non ha cedolini
      await costo(13, "Visita medica dipendenti", "Personale", 80, "2026-03-12");
      await costo(14, "Elaborazione buste paga studio", "Consulenza", 90, "2026-03-12");
      await genera();
      // febbraio: 2000 lordo + 600 contributi; il netto e l'INPS si chiudono, restano le ritenute da versare
      expect(await saldi()).toEqual({ "13.12": -310, "30.03": 90, "30.10": 2000 + 1400 + 80, "30.11": 600 });
    });
    it("tolti i cedolini, la loro scrittura si annulla; dopo la stampa il mese resta quello", async () => {
      await cedolino(2);
      await db.exec(`insert into contabilita_esercizi(company_id,anno,stampato_fino_al) values('${az}',2026,'2026-02-28') on conflict(company_id,anno) do update set stampato_fino_al=excluded.stampato_fino_al`);
      await genera();
      expect(await q("select data_registrazione::text d, descrizione from contabilita_scritture")).toEqual([{ d: "2026-03-01", descrizione: "1 cedolini di 02/2026" }]);
      await db.exec("update hr_cedolini set stato='bozza'");
      await genera();
      expect(await saldi()).toEqual({});
    });

    it("la data corretta arriva nel giornale: sul posto nell'anno, con uno storno fra un anno e l'altro", async () => {
      await movimento({ n: 10, importo: 100, categoria: "utenze", data: "2026-03-10" });
      await genera();
      await db.exec("update prima_nota_entries set entry_date='2026-05-20'");
      expect((await giro()).riallineate).toBe(1);
      expect(await q("select data_registrazione::text d, numero from contabilita_scritture")).toEqual([{ d: "2026-05-20", numero: 1 }]);
      await db.exec("update prima_nota_entries set entry_date='2025-12-30'");
      await genera(2025); await genera(2026);
      expect(await saldi(2025)).toEqual({ "30.04": 100 });
      expect(await saldi(2026)).toEqual({});
    });
    it("un mese chiuso per l'IVA o un anno chiuso non ricevono e non perdono scritture da soli", async () => {
      await movimento({ n: 10, importo: 100, categoria: "utenze", data: "2026-03-10" });
      await genera();
      await db.exec(`insert into fiscalita_periodi(company_id,mese,stato) values('${az}','2026-05-01','chiuso'); update prima_nota_entries set entry_date='2026-05-20'`);
      await genera();
      await db.exec(`insert into contabilita_esercizi(company_id,anno,chiuso_il) values('${az}',2025,now()) on conflict(company_id,anno) do update set chiuso_il=excluded.chiuso_il; update prima_nota_entries set entry_date='2025-05-20'`);
      await genera(2025);
      expect(await q("select data_registrazione::text d from contabilita_scritture")).toEqual([{ d: "2026-03-10" }]);
    });

    it("incassi e pagamenti già registrati seguono la loro fonte", async () => {
      await metti("invoices", { id: id(30), company_id: az, invoice_number: "V-1", document_type: "invoice", client_company_name: "Cliente", issue_date: "2026-02-01", total: 1220, tax_amount: 220 });
      await metti("fatture_vendite_iva", { id: id(30), company_id: az, origine: "importata", tipo: "fattura", numero: "V-1", data_emissione: "2026-02-01", imponibile_totale: 1000, iva_totale: 220, totale_documento: 1220, stato: "emessa" });
      await metti("invoice_payments", { id: id(31), invoice_id: id(30), company_id: az, amount: 500, payment_date: "2026-03-01" });
      await ricevuta(32, { pagata_il: "2026-04-01", categoria_ai: "utenze" });
      await genera();
      await db.exec("update invoice_payments set amount=700; update fatture_ricevute set netto_a_pagare=1100, ritenuta_importo=120");
      await genera();
      expect(await saldi()).toEqual({ "05.01": 520, "05.10": 220, "13.10": -220, "13.12": -120, "20.01": -1000, "30.04": 1000 });
      expect(await q("select count(*)::int n from contabilita_scritture where storno_di is not null")).toEqual([{ n: 0 }]);
    });
    it("un movimento collegato dopo a una fattura e un incasso ricavato non restano doppi", async () => {
      await movimento({ n: 10, importo: 500, verso: "entrata", categoria: "incasso" });
      await metti("invoices", { id: id(30), company_id: az, invoice_number: "V-1", document_type: "invoice", issue_date: "2026-02-01", total: 1220, tax_amount: 220, paid_amount: 500, payment_date: "2026-02-20" });
      await metti("fatture_vendite_iva", { id: id(30), company_id: az, origine: "importata", tipo: "fattura", numero: "V-1", data_emissione: "2026-02-01", imponibile_totale: 1000, iva_totale: 220, totale_documento: 1220, stato: "emessa" });
      await giro();
      expect((await saldi())["05.01"]).toBe(220); // contato due volte
      await metti("invoice_payments", { id: id(31), invoice_id: id(30), company_id: az, amount: 500, payment_date: "2026-03-10", reference: `prima_nota:${id(10)}` });
      await db.exec(`update prima_nota_entries set invoice_id='${id(30)}'`);
      await genera();
      expect((await saldi())["05.01"]).toBe(720);
    });

    it("la fattura del professionista resta fra i servizi; quelle di prima del 5/12/2026 restano dov'erano", async () => {
      await ricevuta(20, { categoria_ai: "professionista" });
      await genera(); await genera();
      expect(await saldi()).toMatchObject({ "30.03": 1000 });
      await db.exec(`update contabilita_scritture set created_at='2026-11-30'; update contabilita_righe set conto_id=(select id from contabilita_conti where codice='30.01') where conto_id=(select id from contabilita_conti where codice='30.03')`);
      await genera();
      expect(await saldi()).toMatchObject({ "30.01": 1000 });
    });
    it("il reverse charge integra con l'aliquota del registro, e col 22 solo se non si sa", async () => {
      const righe = JSON.stringify([{ imponibile: 1000, natura_iva: "N6.3", aliquota: 0 }]);
      await ricevuta(20, { iva_totale: 0, totale_documento: 1000, righe, aliquota_reverse_charge: 10, categoria_ai: "subappalto" });
      await ricevuta(21, { iva_totale: 0, totale_documento: 1000, righe, categoria_ai: "subappalto" });
      await genera();
      expect(await saldi()).toMatchObject({ "05.10": 320, "13.10": -320, "13.04": -2000, "30.02": 2000 });
    });

    it("un F24 e il movimento che lo paga sono un versamento solo, anche con date diverse", async () => {
      await cedolino(2);
      await f24(40, "1001", 310, "2026-03-16"); await f24(41, "DM10", 790, "2026-03-16"); await f24(42, "6002", 200, "2026-03-16");
      await movimento({ n: 10, importo: 1300, data: "2026-03-18", categoria: "fiscale", testo: "F24 telematico" });
      await genera();
      expect(await saldi()).toEqual({ "13.11": 200, "13.30": -1500, "30.10": 2000, "30.11": 600 });
    });
    it("due deleghe lo stesso giorno: ognuna trova i suoi tributi", async () => {
      await f24(40, "6002", 200, "2026-03-16"); await f24(41, "2001", 500, "2026-03-16"); await f24(42, "3812", 90, "2026-03-16");
      await movimento({ n: 10, importo: 290, data: "2026-03-16", categoria: "fiscale", testo: "Delega unica" });
      await movimento({ n: 11, importo: 500, data: "2026-03-16", categoria: "fiscale", testo: "Delega unica" });
      await genera();
      expect(await saldi()).toEqual({ "05.12": 590, "13.11": 200 });
    });
    it("il tributo già nel giornale da solo esce quando arriva il movimento collegato", async () => {
      await f24(40, "6002", 200, "2026-03-16");
      await genera();
      await movimento({ n: 10, importo: 200, data: "2026-03-20", categoria: "fiscale", testo: "Quota", altro: { f24_id: id(40) } });
      await genera();
      expect(await saldi()).toEqual({ "13.11": 200 });
    });
    it("F24 dal PDF e dal registro: i tributi entrano una volta, i crediti col loro segno", async () => {
      await cedolino(2);
      await metti("f24_versamenti", { id: id(60), company_id: az, scadenza_id: id(61), anno: 2026, mese: 2, saldo: 270 });
      for (const [n, codice, debito, credito] of [[62, "1001", 310, 0], [63, "1627", 0, 40]] as const)
        await metti("f24_versamenti_righe", { id: id(n), versamento_id: id(60), company_id: az, sezione: "erario", codice, debito, credito, anno: 2026, mese: 2 });
      await f24(40, "1001", 310, "2026-03-16");
      await movimento({ n: 10, importo: 270, data: "2026-03-16", categoria: "fiscale", testo: "F24", altro: { scadenza_id: id(61) } });
      await genera();
      expect(await saldi()).toEqual({ "13.12": -40, "13.20": -790, "13.30": -1500, "30.10": 2000, "30.11": 600 });
    });
    it("i tributi del personale di un mese senza cedolini sono costo", async () => {
      await cedolino(2);
      await f24(40, "1001", 100, "2026-07-16", { mese: 6 });
      await genera();
      expect(await saldi()).toMatchObject({ "30.10": 2100, "13.12": -310 });
    });

    it("il giroconto fra banca e cassa si registra una volta, sullo stesso conto non sposta niente", async () => {
      await movimento({ n: 10, importo: 400, categoria: "giroconto", testo: "Verso cassa" });
      await movimento({ n: 11, importo: 400, verso: "entrata", categoria: "giroconto", testo: "Da banca", data: "2026-03-11", altro: { account_label: "Cassa cantiere" } });
      await movimento({ n: 12, importo: 70, testo: "GIROCONTO tra conti" });
      await movimento({ n: 13, importo: 70, verso: "entrata", testo: "Giroconto ricevuto" });
      await movimento({ n: 14, importo: 33, testo: "Giroconto senza altra metà" });
      await genera();
      expect(await saldi()).toEqual({ "06.02": 400, "13.90": 33 });
    });
    it("una «Cassa di Risparmio» è una banca", async () => {
      await movimento({ n: 10, importo: 100, categoria: "utenze", altro: { account_label: "Cassa di Risparmio" } });
      await movimento({ n: 11, importo: 40, categoria: "utenze", altro: { account_label: "Cassa contanti" } });
      await genera();
      expect(await saldi()).toEqual({ "06.02": -40, "30.04": 140 });
    });
  });

  // Dopo «dopo la correzione»: parte dal generatore già corretto, com'è in produzione.
  describe("note di credito: lo storno conta una volta sola", () => {
    const emessa = (n: number, tipo: string, stato: string) => metti("documenti_fiscali", { id: id(n), company_id: az, tipo, numero: `E-${n}`, anno: 2026, data_emissione: "2026-02-10", stato,
      imponibile_totale: 50000, iva_totale: 11000, totale_documento: 61000 });
    /** `pagato` è quello che dicono i saldi della fattura: rate, banca, segnata pagata a mano. */
    const storno = (fattura: number, importo: number, pagato: number) => db.exec(`insert into note_credito_storni(company_id,fattura_id,importo) values('${az}','${id(fattura)}',${importo});
      insert into test_saldi values('${id(fattura)}',${pagato})`);
    beforeAll(async () => {
      await db.exec(`create table if not exists note_credito_storni(company_id uuid, fattura_id uuid, importo numeric);
        create table if not exists test_saldi(id uuid, pagato numeric);
        create or replace function private.fatture_ricevute_calcola_saldi(p_company_id uuid, p_anno integer, p_fattura uuid) returns table(id uuid, pagato numeric)
          language sql stable as $$ select t.id, t.pagato from public.test_saldi t where t.id = p_fattura $$;`);
      const sql = await readFile("supabase/migrations/20300131201000_contabilita_note_di_credito_una_volta.sql", "utf8");
      await db.exec(`begin; ${sql} commit;`);
      await db.exec(`begin; ${sql} commit;`);
    }, 60000);

    it("fattura emessa stornata per intero: ricavo, IVA e cliente a zero, non sotto", async () => {
      await emessa(20, "fattura", "stornata");
      await emessa(21, "nota_credito", "emessa");
      await genera();
      expect(await saldi()).toEqual({});
    });
    it("una fattura annullata resta fuori", async () => {
      await emessa(20, "fattura", "annullata");
      await genera();
      expect(await saldi()).toEqual({});
    });
    it("fattura fornitore chiusa tutta dalla nota: nessuna uscita dalla banca", async () => {
      await ricevuta(30, { pagata_il: "2026-03-01" });
      await storno(30, 1220, 0);
      await genera();
      expect(await saldi()).toEqual({ "05.10": 220, "13.04": -1220, "30.01": 1000 });
    });
    it("la nota arriva dopo la registrazione: il pagamento già scritto si toglie", async () => {
      await ricevuta(30, { pagata_il: "2026-03-01" });
      await genera();
      expect(await saldi()).toEqual({ "05.10": 220, "30.01": 1000 });
      await storno(30, 1220, 0);
      await genera();
      expect(await saldi()).toEqual({ "05.10": 220, "13.04": -1220, "30.01": 1000 });
    });
    it("nota per metà: esce solo l'altra metà", async () => {
      await ricevuta(30, { pagata_il: "2026-03-01" });
      await storno(30, 610, 610);
      await genera();
      expect(await saldi()).toMatchObject({ "13.04": -610 });
    });
    it("pagata per intero prima della nota: il pagamento resta intero", async () => {
      await ricevuta(30, { pagata_il: "2026-03-01" });
      await storno(30, 1220, 1220);
      await genera();
      expect(await saldi()).toEqual({ "05.10": 220, "30.01": 1000 });
    });
    it("con la ritenuta, la parte non pagata non la versa nessuno", async () => {
      await ricevuta(30, { pagata_il: "2026-03-01", ritenuta_importo: 200, netto_a_pagare: 1020 });
      await storno(30, 510, 510);
      await genera();
      expect(await saldi()).toMatchObject({ "13.12": -100, "13.04": -610 });
    });
  });
});

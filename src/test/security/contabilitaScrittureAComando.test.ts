/** Le scritture che si chiedono con un pulsante (fine anno, IVA, storni, saldi iniziali) e i partitari, su PostgreSQL vero (PGlite). */
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const az = id(1);
const MIGRAZIONE = "supabase/migrations/20300115092000_contabilita_scritture_a_comando.sql";
const CONTI: Record<string, [string, string]> = {
  "02.02": ["Impianti e macchinari", "attivo"], "02.04": ["Automezzi", "attivo"], "02.91": ["Fondo impianti", "passivo"], "02.93": ["Fondo altri beni", "passivo"],
  "05.01": ["Crediti verso clienti", "attivo"], "05.10": ["IVA su acquisti", "attivo"], "05.11": ["Erario c/IVA a credito", "attivo"], "06.01": ["Banca c/c", "attivo"],
  "07.02": ["Risconti attivi", "attivo"], "10.01": ["Capitale sociale", "passivo"], "10.04": ["Utili a nuovo", "passivo"], "10.05": ["Utile dell'esercizio", "passivo"],
  "13.04": ["Debiti verso fornitori", "passivo"], "13.10": ["IVA su vendite", "passivo"], "13.11": ["Erario c/IVA", "passivo"], "14.01": ["Ratei passivi", "passivo"],
  "20.01": ["Ricavi", "ricavo"], "20.04": ["Altri ricavi", "ricavo"], "30.01": ["Materiali", "costo"], "30.03": ["Servizi", "costo"], "30.21": ["Ammortamento materiali", "costo"],
  "30.40": ["Oneri diversi", "costo"], "40.02": ["Oneri finanziari", "costo"],
};
type Riga = [string, number, string?];
type Valori = Record<string, string | number | null>;
type Liquidazione = { gia_liquidato: boolean; da_aggiornare: boolean; lipe_da_riconfermare: boolean; credito_precedente: number; compensato: number };
type Partite = { scritture: Record<string, string>; soggetti: Record<string, string>; riporto: Array<{ conto_id: string; chiave: string; nome: string; saldo: number }> };

describe("contabilità: le scritture chieste con un pulsante", () => {
  const db = new PGlite();
  const q = async <T,>(sql: string) => (await db.query<T>(sql)).rows;
  const uno = async <T,>(sql: string) => Object.values((await q<Record<string, T>>(sql))[0] ?? {})[0] as T;
  const val = (v: string | number | null) => (v === null ? "null" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);
  const metti = (tabella: string, r: Valori) =>
    db.exec(`insert into ${tabella}(${Object.keys(r).join(",")}) values(${Object.values(r).map(val).join(",")})`);
  /** Il messaggio con cui il database rifiuta, senza lasciare niente dietro. */
  const rifiuto = async (sql: string) => {
    try { await db.query(sql); } catch (e) { return (e as Error).message; }
    throw new Error("Doveva essere rifiutato: " + sql);
  };
  const conto = (codice: string) => id(100 + Object.keys(CONTI).indexOf(codice));
  /** Righe in dare (importo positivo) o in avere (negativo). */
  const righe = (r: Riga[]) => `'${JSON.stringify(r.map(([c, n, d]) => ({ conto_id: conto(c), dare: n > 0 ? n : 0, avere: n < 0 ? -n : 0, descrizione: d ?? null }))).replace(/'/g, "''")}'::jsonb`;
  const scrivi = (data: string, r: Riga[], origine = "manuale", origineId: string | null = null, testo = "Prova") =>
    uno<string>(`select contabilita_inserisci_scrittura('${az}','${data}','${testo}','${testo}',null,null,${righe(r)},'${origine}',${val(origineId)},null)`);
  const viva = (origine: string, anno: number) => uno<string | undefined>(`select id from contabilita_scritture s where origine='${origine}' and esercizio=${anno}
    and not exists(select 1 from contabilita_scritture t where t.storno_di=s.id) order by numero desc limit 1`);
  const elimina = (s: string | undefined) => `select contabilita_elimina_scrittura('${s}',(select revisione from contabilita_scritture where id='${s}'),'prova')`;
  const storna = (s: string | undefined, data: string | null) => `select contabilita_storna_scrittura('${s}',${val(data)},'prova')`;
  const quante = (tabella: string, dove = "true") => uno<number>(`select count(*)::int from ${tabella} where ${dove}`);
  const saldo = async (codice: string, anno: number) => Number(await uno<string | null>(`select sum(r.dare-r.avere) from contabilita_righe r join contabilita_scritture s on s.id=r.scrittura_id
    where s.esercizio=${anno} and r.conto_id='${conto(codice)}'`));
  const risconto = (n: number, esercizio: number, importo: number, dal: string, al: string) => metti("contabilita_ratei_risconti",
    { id: id(n), company_id: az, esercizio, tipo: "risconto_attivo", descrizione: "Polizza", conto_id: conto("30.03"), importo, dal, al });
  const ratei = (anno: number, prova = false) => uno<{ totale: number; registrata: boolean; da_anni_prima_sospese: number }>(`select contabilita_ratei_risconti_registra('${az}',${anno},${prova})`);
  const cespite = (n: number) => metti("cespiti", { id: id(n), company_id: az, descrizione: "Escavatore", categoria: "materiale", sottocategoria: "macchinari", data_acquisto: "2024-01-01",
    costo_storico: 10000, aliquota_amm: 15, fondo_amm: 0 });
  const lipe = (mese: number, vp4: number, vp5: number, stato = "reviewed_commercialista", anno = 2025) => {
    const dal = `${anno}-${String(mese).padStart(2, "0")}-01`;
    return db.exec(`delete from fiscal_reports where period_start='${dal}'; insert into fiscal_reports(id,company_id,report_type,period_start,period_end,status,data_summary) values('${id(700 + mese)}','${az}','lipe','${dal}',
      (date '${dal}'+interval '1 month -1 day')::date,'${stato}','${JSON.stringify({ righi: { vp4, vp5, vp12: 0, vp14_debito: Math.max(vp4 - vp5, 0), vp14_credito: Math.max(vp5 - vp4, 0) } })}')`);
  };
  const iva = (mese: number, prova = true, anno = 2025) => uno<Liquidazione>(`select contabilita_liquida_iva('${az}','${anno}-${mese}-01',(date '${anno}-${mese}-01'+interval '1 month -1 day')::date,${prova})`);

  beforeAll(async () => {
    for (const n of ["schema", "funzioni"]) await db.exec(await readFile(`src/test/fixtures/contabilitaComando/${n}.sql`, "utf8"));
  }, 60000);
  afterAll(() => db.close());
  beforeEach(async () => {
    await db.exec(`set session_replication_role=replica; do $$ declare t text; begin for t in select format('%I.%I',schemaname,tablename) from pg_tables where schemaname in ('public','private') loop
      execute 'delete from '||t; end loop; end $$; set session_replication_role=origin; set test.legge='si'; set test.scrive='si';`);
    await metti("companies", { id: az });
    for (const [codice, [descrizione, natura]] of Object.entries(CONTI))
      await metti("contabilita_conti", { id: conto(codice), company_id: az, codice, codice_standard: codice, descrizione, natura });
  });

  describe("prima della correzione", () => {
    it("i risconti eliminati e rifatti risultano registrati, ma nel giornale non c'è niente", async () => {
      await risconto(10, 2025, 1200, "2025-07-01", "2026-06-30");
      await ratei(2025);
      await db.query(elimina(await viva("ratei_risconti", 2025)));
      expect((await ratei(2025)).registrata).toBe(true);
      expect(await viva("ratei_risconti", 2025)).toBeUndefined();
    });
    it("la fattura stornata a mano resta pronta per essere riscritta dal giro automatico", async () => {
      await db.query(storna(await scrivi("2025-03-01", [["30.01", 100], ["13.04", -100]], "fattura_ricevuta", id(20)), "2025-03-01"));
      expect(await quante("contabilita_escluse")).toBe(0);
    });
    it("con l'IVA di una fattura arrivata a gennaio l'anno non si chiude", async () => {
      await scrivi("2025-12-10", [["30.01", 1000], ["05.10", 220], ["13.04", -1220]]);
      await lipe(12, 0, 0);
      expect(await rifiuto(`select contabilita_chiudi_esercizio('${az}',2025,false)`)).toMatch(/ancora da liquidare/);
    });
  });

  describe("dopo la correzione", () => {
    beforeAll(async () => {
      const sql = await readFile(MIGRAZIONE, "utf8");
      await db.exec(`begin; ${sql} commit;`);
      await db.exec(`begin; ${sql} commit;`); // si può rilanciare
    }, 60000);

    describe("fine anno", () => {
      it("eliminati, gli ammortamenti si rifanno e il registro dei cespiti li segue", async () => {
        await cespite(30);
        const fai = () => db.query(`select contabilita_ammortamenti('${az}',2025,false)`);
        await fai();
        expect(await quante("contabilita_cespiti_quote")).toBe(1);
        await db.query(elimina(await viva("ammortamenti", 2025)));
        expect(await quante("contabilita_cespiti_quote")).toBe(0);
        expect(await quante("contabilita_escluse")).toBe(0);
        await fai();
        expect(await quante("contabilita_cespiti_quote")).toBe(1);
        expect(await saldo("30.21", 2025)).toBe(1500);
        await db.query(storna(await viva("ammortamenti", 2025), "2025-12-31"));
        expect(await quante("contabilita_cespiti_quote")).toBe(0);
        expect(await saldo("30.21", 2025)).toBe(0);
      });
      it("un'esclusione rimasta da prima non blocca più la scrittura chiesta di nuovo", async () => {
        await risconto(10, 2025, 1200, "2025-07-01", "2026-06-30");
        await db.exec(`insert into contabilita_escluse(company_id,origine,origine_id,esercizio,motivo) values('${az}','ratei_risconti',md5('ratei_risconti:${az}:2025')::uuid,2025,'vecchia')`);
        await ratei(2025);
        expect(await viva("ratei_risconti", 2025)).toBeTruthy();
        expect(await quante("contabilita_escluse")).toBe(0);
      });
      it("ratei e risconti: il 31/12 e la riapertura del 1° gennaio se ne vanno insieme", async () => {
        await risconto(10, 2025, 1200, "2025-07-01", "2026-06-30");
        await ratei(2025);
        const riapertura = await viva("riapertura_ratei_risconti", 2026);
        expect(await rifiuto(elimina(riapertura))).toMatch(/annulla quella del 31\/12/);
        expect(await rifiuto(storna(riapertura, "2026-02-01"))).toMatch(/annulla quella del 31\/12/);
        await db.query(elimina(await viva("ratei_risconti", 2025)));
        expect(await quante("contabilita_scritture")).toBe(0);
        expect(await quante("contabilita_revisioni", "operazione='eliminazione'")).toBe(2);
        await ratei(2025);
        await db.query(storna(await viva("ratei_risconti", 2025), "2025-12-31"));
        expect(await viva("riapertura_ratei_risconti", 2026)).toBeUndefined();
        expect([await saldo("30.03", 2025), await saldo("30.03", 2026)]).toEqual([0, 0]);
      });
      it("una polizza di tre anni si rimanda ogni anno, non una volta sola", async () => {
        await risconto(10, 2024, 1096, "2024-01-01", "2026-12-31");
        expect(await ratei(2025, true)).toMatchObject({ totale: 0, da_anni_prima_sospese: 1 });
        await ratei(2024);
        expect(await ratei(2025)).toMatchObject({ totale: 365, da_anni_prima_sospese: 0 });
        // Nel 2025 resta il costo di un anno: 730 tornati dal 2024 meno 365 rimandati al 2026.
        expect([await saldo("30.03", 2024), await saldo("30.03", 2025), await saldo("30.03", 2026)]).toEqual([-730, 365, 365]);
        await risconto(11, 2025, 1096, "2024-01-01", "2026-12-31"); // riscritta a mano nel 2025: conta quella
        expect((await ratei(2025, true)).totale).toBe(365);
      });
      it("la cessione di un bene si annulla solo dal registro, anche col giornale già stampato", async () => {
        await cespite(30);
        await db.exec(`insert into contabilita_esercizi(company_id,anno,stampato_fino_al) values('${az}',2025,'2025-03-31')`);
        await db.query(`select contabilita_cespite_cessione('${id(30)}','2025-02-28',4000,'${conto("06.01")}',false)`);
        expect(await quante("contabilita_scritture", "data_registrazione='2025-04-01' and documento_data='2025-02-28'")).toBe(1);
        const s = await viva("cessione_cespite", 2025);
        expect(await rifiuto(elimina(s))).toMatch(/Annulla cessione/);
        expect(await rifiuto(storna(s, "2025-12-31"))).toMatch(/Annulla cessione/);
        await db.query(`select contabilita_cespite_annulla_cessione('${id(30)}')`);
        expect(await quante("contabilita_cespiti_quote")).toBe(0);
        expect(await quante("cespiti", "is_active and data_dismissione is null")).toBe(1);
      });
      it("propone il conto giusto per ogni tipo di bene, col suo fondo", async () => {
        const ruoli = async (testo: string, categoria = "materiale") => {
          const r = await uno<{ bene: string; fondo: string }>(`select contabilita_cespite_ruoli('${categoria}','${testo.replace(/'/g, "''")}','')`);
          return `${r.bene}/${r.fondo}`;
        };
        expect({
          capannone: await ruoli("Capannone"), autocarro: await ruoli("Autocarro con gru"), automobile: await ruoli("Automobile aziendale"), ufficio: await ruoli("Macchine d'ufficio"),
          computer: await ruoli("Computer portatile"), escavatore: await ruoli("Escavatore"), impianto: await ruoli("Impianto fotovoltaico"), ponteggio: await ruoli("Ponteggio mobile"),
          mobili: await ruoli("Mobili"), altro: await ruoli("Bene qualunque"), software: await ruoli("Software gestionale", "immateriale"),
        }).toEqual({
          capannone: "02.01/02.90", autocarro: "02.04/02.93", automobile: "02.04/02.93", ufficio: "02.05/02.93", computer: "02.05/02.93", escavatore: "02.02/02.91",
          impianto: "02.02/02.91", ponteggio: "02.03/02.92", mobili: "02.05/02.93", altro: "02.03/02.92", software: "01.01/01.01",
        });
      });
      it("il tipo scelto conta prima della descrizione; una partecipazione non si ammortizza", async () => {
        const bene = (categoria: string, tipo: string, descrizione: string) =>
          uno<{ bene: string }>(`select contabilita_cespite_ruoli('${categoria}','${tipo}','${descrizione}')`).then((r) => r.bene);
        expect(await bene("materiale", "Attrezzature", "Kit per autocarro")).toBe("02.03");
        expect(await bene("materiale", "Bene strumentale", "Autocarro usato")).toBe("02.04");
        expect(await bene("finanziaria", "", "Quota del consorzio")).toBe("03.01");
        await cespite(31);
        await db.exec(`update cespiti set categoria='finanziaria' where id='${id(31)}'`);
        const quote = await uno<{ quote: Array<{ id: string }> }>(`select contabilita_ammortamenti('${az}',2025,true)`);
        expect(quote.quote.some((q) => q.id === id(31))).toBe(false);
      });
    });

    describe("storni e date", () => {
      it("lo storno non precede la scrittura; senza data prende oggi o la sua, se è futura", async () => {
        const s = await scrivi("2025-03-10", [["30.01", 100], ["06.01", -100]]);
        expect(await rifiuto(storna(s, "2025-03-09"))).toMatch(/precedente alla scrittura \(10\/03\/2025\)/);
        await db.query(storna(s, null));
        expect(await quante("contabilita_scritture", `storno_di='${s}' and data_registrazione=current_date`)).toBe(1);
        const futura = await uno<string>(`select contabilita_inserisci_scrittura('${az}',current_date+5,'Prova',null,null,null,${righe([["30.01", 10], ["06.01", -10]])},'manuale',null,null)`);
        await db.query(storna(futura, null));
        expect(await quante("contabilita_scritture", `storno_di='${futura}' and data_registrazione=current_date+5`)).toBe(1);
      });
      it("il documento stornato a mano resta fuori finché non lo si riprende", async () => {
        const s = await scrivi("2025-03-01", [["30.01", 100], ["13.04", -100]], "fattura_ricevuta", id(20));
        await db.query(storna(s, "2025-03-01"));
        expect(await scrivi("2025-03-01", [["30.01", 100], ["13.04", -100]], "fattura_ricevuta", id(20))).toBeNull();
        expect(await uno<boolean>(`select contabilita_riprendi_documento('${az}','fattura_ricevuta','${id(20)}')`)).toBe(true);
        expect(await scrivi("2025-03-01", [["30.01", 100], ["13.04", -100]], "fattura_ricevuta", id(20))).toBeTruthy();
      });
      it("una scrittura a mano o un accredito POS stornati non finiscono fra i documenti esclusi", async () => {
        await db.query(storna(await scrivi("2025-03-01", [["30.01", 100], ["06.01", -100]]), "2025-03-01"));
        await db.query(storna(await scrivi("2025-03-01", [["06.01", 100], ["05.01", -100]], "accredito_pos", id(21)), "2025-03-01"));
        expect(await quante("contabilita_escluse")).toBe(0);
      });
      it("rifiuta un anno impossibile e accetta quello dopo", async () => {
        const prova = (d: string) => `select contabilita_registra_scrittura('${az}',${d},'Prova',null,null,null,${righe([["30.01", 10], ["06.01", -10]])})`;
        expect(await rifiuto(prova("'2062-01-10'"))).toMatch(/non è plausibile/);
        expect(await rifiuto(prova("'1026-01-10'"))).toMatch(/non è plausibile/);
        await db.query(prova("(current_date+interval '1 year')::date"));
      });
      it("non stampa in definitivo un anno col precedente ancora aperto", async () => {
        await scrivi("2024-05-01", [["30.01", 100], ["06.01", -100]]);
        await scrivi("2025-05-01", [["30.01", 100], ["06.01", -100]]);
        const stampa = `select contabilita_stampa_definitiva('${az}',2025,'2025-06-30')`;
        expect(await rifiuto(stampa)).toMatch(/Chiudi prima l'esercizio 2024/);
        await db.query(`select contabilita_chiudi_esercizio('${az}',2024,false)`);
        await db.query(stampa);
        expect(await uno<string>("select stampato_fino_al::text from contabilita_esercizi where anno=2025")).toBe("2025-06-30");
      });
    });

    describe("liquidazione IVA", () => {
      it("riconfermata con altri importi si aggiorna, con lo storno della prima", async () => {
        await lipe(1, 1010, 704);
        expect(await iva(1, false)).toMatchObject({ gia_liquidato: true, da_aggiornare: false });
        await expect(iva(1, false)).rejects.toThrow(/già liquidato/);
        await lipe(1, 1010, 604);
        expect(await iva(1)).toMatchObject({ gia_liquidato: true, da_aggiornare: true });
        await iva(1, false);
        expect(await saldo("13.11", 2025)).toBe(-406);
        expect([await quante("contabilita_scritture", "origine='liquidazione_iva'"), await quante("contabilita_scritture", "origine='storno'")]).toEqual([2, 1]);
        expect((await iva(1)).da_aggiornare).toBe(false);
      });
      it("rifacendo un mese a credito il credito non si raddoppia", async () => {
        await lipe(1, 0, 300);
        await iva(1, false);
        await lipe(1, 0, 250);
        expect((await iva(1)).credito_precedente).toBe(0);
        await iva(1, false);
        await lipe(2, 500, 0);
        expect(await iva(2)).toMatchObject({ credito_precedente: 250, compensato: 250 });
      });
      it("se cambia il credito di gennaio, anche febbraio è da aggiornare", async () => {
        await lipe(1, 0, 300); await iva(1, false);
        await lipe(2, 500, 0); await iva(2, false);
        expect((await iva(2)).da_aggiornare).toBe(false);
        await lipe(1, 0, 200); await iva(1, false);
        expect(await iva(2)).toMatchObject({ da_aggiornare: true, compensato: 200 });
      });
      it("riaperta la LIPE lo dice; corretta a mano su un altro conto non chiede di rifarla", async () => {
        await lipe(1, 1000, 400); await iva(1, false);
        await lipe(1, 1000, 400, "draft");
        expect(await iva(1)).toMatchObject({ lipe_da_riconfermare: true, da_aggiornare: false });
        await lipe(1, 1000, 400);
        const s = await viva("liquidazione_iva", 2025);
        await db.query(`select contabilita_modifica_scrittura('${s}',(select revisione from contabilita_scritture where id='${s}'),'2025-01-31','Liquidazione IVA',null,null,null,
          ${righe([["13.10", 1000], ["05.10", -400], ["13.11", -500], ["30.40", -100]])})`);
        expect((await iva(1)).da_aggiornare).toBe(false);
        await lipe(1, 1000, 350);
        expect((await iva(1)).da_aggiornare).toBe(true);
      });
      it("l'anno si chiude con l'IVA di una fattura arrivata a gennaio, che passa all'anno dopo", async () => {
        await scrivi("2025-12-05", [["05.01", 6100], ["20.01", -5000], ["13.10", -1100]]);
        await scrivi("2025-12-10", [["30.01", 1000], ["05.10", 220], ["13.04", -1220]]);
        await lipe(12, 1100, 0);
        const chiudi = `select contabilita_chiudi_esercizio('${az}',2025,false)`;
        expect(await rifiuto(chiudi)).toMatch(/ancora da liquidare/);
        await iva(12, false);
        expect(await uno<Record<string, number>>(`select contabilita_chiudi_esercizio('${az}',2025,true)`)).toMatchObject({ iva_non_liquidata: 0, iva_a_nuovo: 220 });
        await db.query(chiudi);
        expect([await saldo("05.10", 2026), await saldo("13.11", 2026)]).toEqual([220, -1100]);
      });
      it("ma non se una LIPE confermata dell'anno manca ancora dal giornale", async () => {
        await scrivi("2025-11-05", [["05.01", 1220], ["20.01", -1000], ["13.10", -220]]);
        await lipe(11, 220, 0); await lipe(12, 0, 0);
        await db.exec(`update fiscal_reports set data_summary=jsonb_set(data_summary,'{righi,vp5}','1') where id='${id(712)}'`);
        await iva(12, false);
        expect(await rifiuto(`select contabilita_chiudi_esercizio('${az}',2025,false)`)).toMatch(/ancora da liquidare/);
      });
    });

    describe("saldi iniziali", () => {
      const apri = (r: Riga[], anno = 2025) => `select contabilita_registra_apertura('${az}',${anno},${righe(r)})`;
      it("una scrittura d'apertura al 1° gennaio, una volta sola e senza costi né ricavi", async () => {
        expect(await rifiuto(apri([["06.01", 100], ["20.01", -100]]))).toMatch(/solo conti del patrimonio: «20.01 Ricavi»/);
        await db.query(apri([["06.01", 1000], ["05.01", 500], ["10.01", -1500]]));
        expect(await q("select origine, data_registrazione::text d, causale from contabilita_scritture")).toEqual([{ origine: "apertura", d: "2025-01-01", causale: "Apertura conti" }]);
        expect(await rifiuto(apri([["06.01", 1], ["10.01", -1]]))).toMatch(/ha già i suoi saldi iniziali \(scrittura n\. 1\)/);
        await db.query(elimina(await viva("apertura", 2025)));
        await db.query(apri([["06.01", 1], ["10.01", -1]]));
      });
      it("chi non può scrivere non la registra", async () => {
        await db.exec("set test.scrive='no'");
        expect(await rifiuto(apri([["06.01", 1], ["10.01", -1]]))).toMatch(/Accesso negato/);
      });
      it("riaprendo l'anno prima, i saldi scritti a mano restano", async () => {
        await scrivi("2024-05-01", [["30.01", 100], ["06.01", -100]]);
        await db.query(apri([["06.01", 1000], ["10.01", -1000]]));
        await db.query(`select contabilita_chiudi_esercizio('${az}',2024,false)`);
        expect(await quante("contabilita_scritture", "origine='apertura'")).toBe(1);
        await db.query(`select contabilita_riapri_esercizio('${az}',2024,'prova')`);
        expect(await viva("apertura", 2025)).toBeTruthy();
      });
    });

    describe("partitari", () => {
      const partite = (anno = 2025) => uno<Partite>(`select contabilita_partite_soggetti('${az}',${anno})`);
      const fattura = async (n: number, r: Valori, importo = 100, data = "2025-02-01") => {
        await metti("fatture_ricevute", { id: id(n), company_id: az, data_fattura: data, ...r });
        return scrivi(data, [["30.01", importo], ["13.04", -importo]], "fattura_ricevuta", id(n), "Fattura");
      };
      const paga = (origine: string, n: number, importo = 100, data = "2025-03-01") => scrivi(data, [["13.04", importo], ["06.01", -importo]], origine, id(n), "Pagamento");

      it("la fattura e i suoi pagamenti, da qualunque strada, sono dello stesso fornitore", async () => {
        await metti("suppliers", { id: id(40), company_id: az, name: "Edil Rossi S.r.l.", vat_number: "IT 0123456 7890" });
        await metti("company_costs", { id: id(41), company_id: az, supplier_id: id(40) });
        const s = [await fattura(50, { cedente_piva: "01234567890", cedente_ragione_sociale: "EDIL ROSSI SRL", company_cost_id: id(41) }), await paga("pagamento", 50)];
        await metti("bank_reconciliations", { id: id(42), company_id: az, fattura_ricevuta_id: id(50) });
        s.push(await paga("pagamento_banca", 42));
        await metti("prima_nota_entries", { id: id(43), company_id: az, cost_id: id(41) });
        s.push(await paga("prima_nota", 43));
        await metti("prima_nota_entries", { id: id(44), company_id: az, supplier_id: id(40) });
        s.push(await paga("prima_nota", 44));
        const p = await partite();
        expect(new Set(s.map((x) => p.scritture[x])).size).toBe(1);
        expect(p.scritture[s[0]]).toMatch(/^id:/);
        expect(Object.values(p.soggetti)).toEqual(["EDIL ROSSI SRL"]);
      });
      it("senza partita IVA le fatture stanno insieme per nome, ma non sono certe", async () => {
        const a = await fattura(50, { cedente_ragione_sociale: "Bianchi S.n.c." });
        const b = await fattura(51, { cedente_ragione_sociale: "BIANCHI  S.N.C." });
        const c = await fattura(52, { cedente_ragione_sociale: "Verdi" });
        const p = await partite();
        expect(p.scritture[a]).toMatch(/^nome:/);
        expect(p.scritture[b]).toBe(p.scritture[a]);
        expect(p.scritture[c]).not.toBe(p.scritture[a]);
      });
      it("lo storno segue la sua scrittura, e il movimento senza niente resta da verificare", async () => {
        const a = await fattura(50, { cedente_piva: "P1" });
        await db.query(storna(a, "2025-02-01"));
        await metti("prima_nota_entries", { id: id(45), company_id: az });
        const c = await paga("prima_nota", 45);
        const p = await partite();
        const st = await uno<string>(`select id from contabilita_scritture where storno_di='${a}'`);
        expect(p.scritture[st]).toBe(p.scritture[a]);
        expect(p.scritture[c]).toBeUndefined();
      });
      it("dopo la chiusura dice di chi è ogni credito e debito, al centesimo dell'apertura", async () => {
        await fattura(50, { cedente_piva: "P1", cedente_ragione_sociale: "Uno" }, 100);
        await fattura(51, { cedente_piva: "P2", cedente_ragione_sociale: "Due" }, 250);
        await paga("pagamento", 50);
        await db.query(`select contabilita_chiudi_esercizio('${az}',2025,false)`);
        await fattura(52, { cedente_piva: "P2", cedente_ragione_sociale: "Due" }, 50, "2026-02-01");
        const p = await partite(2026);
        expect(p.riporto.map((r) => [r.nome, r.saldo])).toEqual([["Due", -250]]);
        expect(Object.values(p.scritture)).toEqual([p.riporto[0].chiave]);
        // Il terzo anno riporta la somma dei due, senza contare due volte l'apertura del secondo.
        await db.query(`select contabilita_chiudi_esercizio('${az}',2026,false)`);
        expect((await partite(2027)).riporto.map((r) => [r.nome, r.saldo])).toEqual([["Due", -300]]);
      });
      it("chi non può leggere la contabilità non li vede", async () => {
        await db.exec("set test.legge='no'");
        await expect(partite()).rejects.toThrow(/Accesso negato/);
      });
    });

    it("lo script di rettifica dei conti riconosce il corpo che c'è adesso", async () => {
      const impronta = await uno<string>("select md5(prosrc) from pg_proc where proname='contabilita_inserisci_scrittura'");
      expect(await readFile("scripts/sql/audit-conti-rettifica-verificata.sql", "utf8")).toContain(`'${impronta}'`);
    });

    it("le funzioni nuove sono chiuse al pubblico e quelle interne a tutti", async () => {
      const aperte = await q<{ f: string }>(`select n.nspname||'.'||p.proname f from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where p.proname in ('contabilita_registra_apertura','contabilita_partite_soggetti','contabilita_origine_comandata','contabilita_origine_automatica','contabilita_verifica_annullabile',
          'contabilita_riapertura_ratei','contabilita_iva_anno_liquidata','contabilita_codice_fiscale_pulito') and has_function_privilege('anon',p.oid,'execute')`);
      expect(aperte).toEqual([]);
      expect(await q(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in ('contabilita_origine_comandata','contabilita_verifica_annullabile',
        'contabilita_riapertura_ratei','contabilita_iva_anno_liquidata') and has_function_privilege('authenticated',p.oid,'execute')`)).toEqual([]);
    });
  });
});

/** Registro F24: acconto IVA dei mensili, annullo e rifacimento, pagamento segnato e tolto, pagamento dalla Prima nota (PGlite). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { c, migrazione, other, setup } from "../logic/ivaPglite";

const VERIFICA = "  perform public.fiscalita_verifica_scrittura(c);";
type F24 = { id: string; mese: number; importo: string; stato: string; pagato: string | null; note: string };

describe("registro F24", () => {
  let db: PGlite;
  const rifiuto = async (sql: string) => {
    try { await db.query(sql); } catch (e) { return (e as Error).message; }
    throw new Error("Doveva essere rifiutato: " + sql);
  };
  const registra = async (codice: string, mese: number, importo = 100) => {
    const v = (await db.query<{ v: string }>(`select fiscalita_f24_anteprima('${c}',2026,${mese})->>'versione' v`)).rows[0].v;
    return db.query(`select fiscalita_f24_conferma('${c}',2026,${mese},'${v}','[{"tributo_code":"${codice}","importo":${importo}}]','Prospetto dello studio')`);
  };
  const f24 = async (codice: string) => (await db.query<F24>(`select id, mese, importo::text, stato, data_pagamento::text pagato, note from f24_entries where tributo_code='${codice}' order by (stato='annullato') desc, importo`)).rows;
  const segna = (codice: string, campi: string) => `update f24_entries set ${campi} where tributo_code='${codice}'`;
  const PAGATO = "stato='pagato', data_pagamento='2026-05-18', note=note||' · Quietanza ABC'";
  const RIPORTATO = "stato='da_pagare', data_pagamento=null, note=note||' · Riportato: errore'";

  beforeAll(async () => {
    db = await setup();
    await db.exec(`
      create table fiscal_reports(id uuid primary key default gen_random_uuid(), company_id uuid, report_type text, period_start date, period_end date, status text, data_summary jsonb,
        ade_protocol_number text, updated_at timestamptz);
      create table fattura_allegati(company_id uuid, f24_entry_id uuid);
      create table prima_nota_entries(id uuid primary key, company_id uuid, direction text, entry_date date, amount numeric, f24_id uuid, reversal_of uuid);
      create function giorno_lavorativo_successivo(date) returns date language sql immutable as 'select $1 + case extract(dow from $1) when 6 then 2 when 0 then 1 else 0 end';
      create function user_can_write_accountant_company(uuid) returns boolean language sql stable as 'select false';
      create function has_role(uuid,text) returns boolean language sql stable as 'select false';
      alter table f24_entries drop constraint f24_entries_company_id_anno_mese_tributo_code_key;
      create unique index ux_f24_entries_periodo_tributo on f24_entries(company_id,anno,mese,tributo_code);`);
    await db.exec(migrazione("20281105430000_f24_codici_completi"));
    const finanza = migrazione("20290423101000_finanza_liquidazione_f24");
    await db.exec(finanza.slice(0, finanza.indexOf("-- La scadenza finale")));
    // Il passo che 20300115091000 aggiunge al controllo del registro, senza il resto di quella migrazione.
    await db.exec(`create or replace function private.fisco_puo_scrivere(uuid) returns boolean language sql stable as $$select $1='${c}'::uuid and coalesce(current_setting('test.scrive',true),'si')='si'$$;
      do $g$ declare d text:=pg_get_functiondef('private.fiscalita_guard()'::regprocedure); begin
        execute replace(d,'${VERIFICA}','  if tg_table_name <> ''f24_entries'' or private.fisco_puo_scrivere(c) is not true or public.utente_bloccato() or public.utente_sola_lettura(c)'||E'\\n   then perform public.fiscalita_verifica_scrittura(c); end if;'); end $g$;`);
  }, 60000);
  afterAll(() => db?.close());
  const svuota = () => db.exec(`set session_replication_role=replica; delete from f24_entries; delete from fiscalita_periodi; delete from prima_nota_entries; delete from fiscal_reports; set session_replication_role=origin; set test.scrive='si'; set test.readonly='no';`);
  beforeEach(svuota);

  it("prima della correzione l'acconto dei mensili è rifiutato e un F24 annullato non si rifà", async () => {
    await expect(registra("6013", 12)).rejects.toThrow(/Codice erariale/);
    await registra("1040", 5);
    await db.query(segna("1040", "stato='annullato', note=note||' · Annullato'"));
    await expect(registra("1040", 5, 90)).rejects.toThrow(/già registrato/);
  });

  describe("dopo la correzione", () => {
    beforeAll(async () => {
      await svuota();
      for (let i = 0; i < 2; i++) await db.exec(`begin; ${migrazione("20300115094000_f24_acconto_iva_e_correzioni")} commit;`); // si può rilanciare
    });

    it("l'acconto IVA ha il suo codice, e ogni codice IVA il suo mese", async () => {
      await registra("6013", 12, 880);
      await registra("6031", 3);
      await registra("6034", 12);
      await registra("6005", 5);
      await expect(registra("6013", 11)).rejects.toThrow(/il 6013 va sul mese 12/);
      await expect(registra("6035", 1)).rejects.toThrow(/il 6035 va sul mese 12/);
      await expect(registra("6032", 4)).rejects.toThrow(/il 6032 va sul mese 6/);
      await registra("6099", 3); // il saldo annuale non ha un mese obbligato
    });
    it("annullato, si rifà giusto; due vivi insieme no", async () => {
      await registra("1040", 5);
      await db.query(segna("1040", "stato='annullato', note=note||' · Annullato'"));
      await registra("1040", 5, 90);
      expect((await f24("1040")).map((r) => [r.importo, r.stato])).toEqual([["100", "annullato"], ["90", "da_pagare"]]);
      await expect(registra("1040", 5, 80)).rejects.toThrow(/già registrato/);
      expect(await rifiuto("update f24_entries set stato='da_pagare' where stato='annullato'")).toMatch(/ux_f24_entries_periodo_tributo_vivo/);
    });
    it("a mese chiuso l'importo non cambia, ma il pagamento si segna", async () => {
      await registra("6004", 4);
      await db.query(`select fiscalita_transizione_periodo('${c}','2026-04-01',0,'chiuso','Mese verificato')`);
      expect(await rifiuto(segna("6004", "importo=101"))).toMatch(/Periodo fiscale chiuso/);
      expect(await rifiuto(segna("6004", "stato='annullato', note=note||' · x'"))).toMatch(/Periodo fiscale chiuso/);
      expect(await rifiuto(segna("6004", `importo=101, ${PAGATO}`))).toMatch(/Periodo fiscale chiuso/);
      await db.query(segna("6004", PAGATO));
      expect((await f24("6004"))[0]).toMatchObject({ stato: "pagato", pagato: "2026-05-18" });
    });
    it("il pagamento non è futuro, e quello segnato per sbaglio si toglie col motivo", async () => {
      await registra("1001", 4);
      expect(await rifiuto(segna("1001", "stato='pagato', data_pagamento=current_date+2, note=note||' · Quietanza'"))).toMatch(/non può essere futura/);
      await db.query(segna("1001", PAGATO));
      expect(await rifiuto(segna("1001", "importo=1"))).toMatch(/immutabile/);
      expect(await rifiuto(segna("1001", "stato='da_pagare', data_pagamento=null"))).toMatch(/immutabile/); // serve il motivo
      expect(await rifiuto(segna("1001", `importo=1, ${RIPORTATO}`))).toMatch(/immutabile/);
      expect(await rifiuto(segna("1001", "stato='annullato', data_pagamento=null, note=note||' · x'"))).toMatch(/immutabile/);
      await db.query(segna("1001", RIPORTATO));
      expect((await f24("1001"))[0]).toMatchObject({ stato: "da_pagare", pagato: null });
    });
    it("chi non amministra non segna niente da sé", async () => {
      await registra("1001", 4);
      await db.exec("set test.scrive='no'; set test.readonly='yes'");
      expect(await rifiuto(segna("1001", PAGATO))).toMatch(/consultazione|autorizzat|lettura|permess/i);
    });
    it("dalla liquidazione: l'F24 annullato a mano non impedisce quello nuovo", async () => {
      await registra("6001", 1, 50);
      await db.query(segna("6001", "stato='annullato', note=note||' · Annullato'"));
      const r = (await db.query<{ r: { id: string } }>(`insert into fiscal_reports(company_id,report_type,period_start,data_summary) values('${c}','lipe','2026-01-01','{"mese":1,"righi":{"vp14_debito":306}}')
        returning private.f24_iva_sincronizza(fiscal_reports.*,true,null) r`)).rows[0].r;
      expect((await f24("6001")).find((x) => x.id === r.id)).toMatchObject({ importo: "306", stato: "da_pagare" });
    });

    describe("pagato dalla Prima nota", () => {
      const mov = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
      const movimento = (n: number, f: string | null, data = "2026-05-18", storno: string | null = null) =>
        db.query("insert into prima_nota_entries values($1,$2,$3,$4,100,$5,$6)", [mov(n), c, storno ? "entrata" : "uscita", data, f, storno]);

      it("registrato il movimento è pagato quel giorno; tolto torna da pagare", async () => {
        await registra("1040", 4);
        const id = (await f24("1040"))[0].id;
        await db.exec("set test.scrive='no'; set test.readonly='yes'"); // la registra chi tiene la Prima nota, anche se non amministra
        await movimento(1, id);
        expect((await f24("1040"))[0]).toMatchObject({ stato: "pagato", pagato: "2026-05-18", note: "Prospetto dello studio · Pagato in Prima nota il 18/05/2026" });
        await db.query(`update prima_nota_entries set entry_date='2026-05-20' where id='${mov(1)}'`);
        expect((await f24("1040"))[0]).toMatchObject({ stato: "pagato", pagato: "2026-05-20", note: "Prospetto dello studio · Pagato in Prima nota il 20/05/2026" });
        await db.exec("set test.scrive='si'; set test.readonly='no'");
        expect(await rifiuto(segna("1040", RIPORTATO))).toMatch(/elimina o storna quello/);
        await db.query(`delete from prima_nota_entries where id='${mov(1)}'`);
        expect((await f24("1040"))[0]).toMatchObject({ stato: "da_pagare", pagato: null, note: "Prospetto dello studio" });
      });
      it("stornato torna da pagare, e tolto lo storno è di nuovo pagato", async () => {
        await registra("1040", 4);
        const id = (await f24("1040"))[0].id;
        await movimento(1, id);
        await movimento(2, null, "2026-05-19", mov(1));
        expect((await f24("1040"))[0].stato).toBe("da_pagare");
        await db.query(`delete from prima_nota_entries where id='${mov(2)}'`);
        expect((await f24("1040"))[0]).toMatchObject({ stato: "pagato", pagato: "2026-05-18" });
      });
      it("un pagamento con la quietanza non lo tocca, e nemmeno l'F24 di un'altra azienda", async () => {
        await registra("1040", 4);
        await db.query(segna("1040", PAGATO));
        const id = (await f24("1040"))[0].id;
        await db.query("insert into prima_nota_entries values($1,$2,'uscita','2026-06-01',100,$3,null)", [mov(3), other, id]);
        await db.query(`delete from prima_nota_entries where id='${mov(3)}'`);
        expect((await f24("1040"))[0]).toMatchObject({ stato: "pagato", pagato: "2026-05-18" });
      });
    });

    it("le funzioni interne non sono eseguibili da chi usa l'app", async () => {
      expect((await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'
        and p.proname in ('f24_mese_del_tributo','f24_pagato_in_prima_nota','f24_segue_prima_nota') and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))`)).rows).toEqual([]);
    });
  });
});

// @vitest-environment node
/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";

const directory = "supabase/migrations/";
const leggi = (versione: string) => {
  const file = readdirSync(directory).filter(x => x.startsWith(versione + "_"));
  if (file.length !== 1) throw Error(versione);
  return readFileSync(directory + file[0], "utf8");
};
function funzione(versione: string, nome: string) {
  const testo = leggi(versione);
  const inizio = testo.indexOf("CREATE OR REPLACE FUNCTION public.contabilita_" + nome + "(");
  const parte = testo.slice(inizio);
  const delimitatore = parte.match(/AS (\$\w*\$)/)?.[1];
  if (inizio < 0 || !delimitatore || !parte.includes(delimitatore + ";")) throw Error(nome);
  return parte.slice(0, parte.indexOf(delimitatore + ";") + delimitatore.length + 1);
}

it("quote di competenza, ammortamento, epilogo, riporto, riapertura motivata e seconda chiusura", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(readFileSync("scripts/finance/fixture.sql", "utf8"));
    await pg.exec(`
      create function auth.role() returns text language sql as $$select 'authenticated'$$;
      create function contabilita_puo_leggere(uuid) returns boolean language sql as $$select $1=get_my_company_id()$$;
      create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select $1=get_my_company_id()$$;
      alter table contabilita_conti add codice text,add natura text,add descrizione text,add mastro_id uuid,
        add attivo boolean default true,add movimentabile boolean default true;
      create function contabilita_conti_per_ruolo(uuid) returns jsonb language sql as
        $$select jsonb_object_agg(codice,id) from contabilita_conti where company_id=$1$$;
      create table contabilita_escluse(company_id uuid,origine text,origine_id uuid);
      alter table contabilita_scritture alter id set default gen_random_uuid(),add numero int,
        add causale text,add descrizione text,add documento_numero text,add documento_data date,add created_by uuid;
      alter table contabilita_righe add descrizione text,add riga int;
      alter table contabilita_esercizi add chiuso_da uuid,add aggiornato_il timestamptz,add unique(company_id,anno);
      create table cespiti(costo_storico numeric,aliquota_amm numeric,vita_utile_mesi int,data_acquisto date);
      insert into cespiti values(10000,20,null,'2026-03-01');
      -- La checklist esterna di fine anno è simulata. I saldi sono calcolati dalle funzioni di progetto.
      create function contabilita_fine_anno(uuid,int,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
      create function contabilita_documento_registrato(uuid,text,uuid) returns boolean language sql as $$select false$$;
      insert into contabilita_conti(id,company_id,codice,natura)
      select md5(k)::uuid,get_my_company_id(),k,n from (values
        ('01','attivo'),('10.04','passivo'),('10.05','passivo'),('13.10','passivo'),('05.10','attivo'),
        ('30','costo'),('40','ricavo'),('12','passivo')) v(k,n);
    `);
    for (const [v,nome] of [
      ["20290312100000","cespite_aliquota"],["20290312100000","cespite_quota"],
      ["20290312240000","quota_rateo_risconto"],["20290210130000","riga"],
      ["20290608100000","inserisci_scrittura"],["20290312150000","periodo_chiuso"],
      ["20290312240000","chiudi_esercizio"],["20290312150000","riapri_esercizio"],
    ]) await pg.exec(funzione(v,nome));
    await pg.exec(leggi("20290902095000"));
    await pg.exec("create trigger periodo before insert on contabilita_scritture for each row execute function contabilita_periodo_chiuso()");
    const valore = async (q: string) => (await pg.query<{v:number}>("select ("+q+")::float8 v")).rows[0].v;
    const quota = (anno:number,fondo:number) => valore(`select contabilita_cespite_quota(c,${anno},${fondo}) from cespiti c`);
    expect(await quota(2026,0)).toBe(1000);
    expect(await quota(2027,1000)).toBe(2000);
    expect(await quota(2031,9000)).toBe(1000);
    expect(await quota(2032,10000)).toBe(0);
    const competenza = (tipo:string) => valore(`contabilita_quota_rateo_risconto('${tipo}',620,'2026-12-01','2027-01-31',2026)`);
    expect(await competenza("rateo_passivo")).toBe(310);
    expect(await competenza("risconto_attivo")).toBe(310);
    expect(await competenza("fattura_da_ricevere")).toBe(620);
    const registra = (dare:string,avere:string,n:number) => pg.exec(`
      select contabilita_inserisci_scrittura(get_my_company_id(),'2026-12-31','Prova',null,null,null,
        contabilita_riga(md5('${dare}'),'dare',${n},null)||contabilita_riga(md5('${avere}'),'avere',${n},null),
        'manuale',null,null)`);
    const chiudi = "select contabilita_chiudi_esercizio(get_my_company_id(),2026,false)";
    const riapri = "select contabilita_riapri_esercizio(get_my_company_id(),2026,'Riesame') esito";
    const saldo = (codice:string,anno:number) => valore(`select sum(r.dare-r.avere) from contabilita_righe r
      join contabilita_scritture s on r.scrittura_id=s.id where s.esercizio=${anno} and r.conto_id=md5('${codice}')::uuid`);
    await registra("01","40",5000);
    await registra("30","12",await quota(2026,0));
    await registra("30","12",await competenza("rateo_passivo"));
    await registra("01","13.10",220);
    await expect(pg.exec(chiudi)).rejects.toThrow(/IVA/);
    await registra("13.10","12",220);
    await expect(pg.exec("select contabilita_chiudi_esercizio(gen_random_uuid(),2026,false)")).rejects.toThrow(/Accesso negato/);
    await pg.exec(chiudi);
    expect(await saldo("30",2026)).toBe(0);
    expect(await saldo("10.04",2027)).toBe(-3690);
    expect(await saldo("01",2027)).toBe(5220);
    await expect(registra("30","01",20)).rejects.toThrow(/chiuso/);
    await expect(pg.exec(chiudi)).rejects.toThrow(/già chiuso/);
    await expect(pg.exec(riapri.replace("Riesame",""))).rejects.toThrow(/motivo/);
    expect((await pg.query(riapri)).rows).toEqual([{esito:{stornate:2}}]);
    expect(await saldo("10.04",2027)).toBe(0);
    await registra("30","01",20);
    await pg.exec(chiudi);
    expect(await saldo("10.04",2027)).toBe(-3670);
    expect(await saldo("01",2027)).toBe(5200);
    await pg.exec("update contabilita_esercizi set stampato_fino_al='2026-12-31' where anno=2026");
    await expect(pg.exec(riapri)).rejects.toThrow(/definitivo/);
  } finally { await pg.close(); }
},30000);

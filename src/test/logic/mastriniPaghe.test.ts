// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { mastrino } from "@/lib/contabilita/mastrini";
import type { Scrittura } from "@/lib/contabilita/libroGiornale";

it("riporta paghe e versamenti su esercizi diversi senza sommare di nuovo i costi", async () => {
  const db = new PGlite();
  try {
    const sql = (nome: string) => readFileSync("supabase/migrations/" + nome + ".sql", "utf8");
    const helper = sql("20290210130000_contabilita_genera_corretta");
    const paghe = sql("20290312210000_contabilita_lotto_a_utile_iva").split("ELSIF e.tipo = 'cedolini' THEN")[1].split("-- Il mese si registra")[0];
    const f24 = sql("20290901190000_contabilita_f24_versamenti_per_tributo").split("-- F24 caricato dal PDF:")[1].split("SELECT jsonb_agg")[1].split("END IF;")[0].replaceAll("''", "'");
    const conti = Object.fromEntries(["30.10","30.11","13.12","13.20","13.30","13.31"].map(c => [c,c]));
    await db.exec(`
      ${helper.slice(helper.indexOf("CREATE OR REPLACE FUNCTION public.contabilita_riga(")).split("REVOKE")[0]}
      create table hr_cedolini(company_id int, anno int, mese int, stato text, lordo numeric, ritenute_irpef numeric, contributi_dipendente numeric, contributi_datore numeric, netto numeric);
      create table f24_versamenti(id int,company_id int,scadenza_id int,saldo numeric);
      create table f24_versamenti_righe(id serial,versamento_id int,sezione text,codice text,causale text,ente text,debito numeric,credito numeric);
      create function prova(p_company int, periodo date) returns jsonb language plpgsql as $$
      declare r record; e record; k jsonb := '${JSON.stringify(conti)}'; dif numeric; v_righe jsonb;
      begin select periodo as data into e; ${paghe} return v_righe; end $$;
      create function tributi(p_company int, scad int, importo numeric) returns jsonb language plpgsql as $$
      declare r record; v_f24 jsonb;
      begin select scad as scadenza_id, importo as amount into r; SELECT jsonb_agg${f24} return v_f24; end $$;
    `);
    const costi = [10000,1000,900,2200,7600];
    const tributi = [["inps","5106","DM10",3100,0],["erario","1001","",1100,0],["erario","1701","",0,100]];
    const saldo = 4100;
    const scritture: Scrittura[] = [];
    for (const mese of [10,11,12]) {
      const data = "2026-" + mese + "-01";
      await db.exec(`insert into hr_cedolini values (1,2026,${mese},'emesso',${costi}), (1,2026,${mese},'bozza',1,0,0,0,1), (2,2026,${mese},'pagato',1,0,0,0,1);
        insert into f24_versamenti values (${mese},1,${mese},${saldo});`);
      for (const t of tributi) await db.query("insert into f24_versamenti_righe(versamento_id,sezione,codice,causale,debito,credito) values ($1,$2,$3,$4,$5,$6)", [mese,...t]);
      const righe = (await db.query<{r: Scrittura["contabilita_righe"]}>("select prova(1,$1) r",[data])).rows[0].r;
      const versamento = (await db.query<{v: {t:string;i:number}[]}>("select tributi(1,$1,$2) v",[mese,saldo])).rows[0].v;
      expect((await db.query("select tributi(2,$1,$2) v, tributi(1,$1,$2::numeric+1) err",[mese,saldo])).rows[0]).toEqual({v:null,err:null});
      expect(versamento.length).toBe(tributi.length);
      expect(versamento.reduce((s,x)=>s+Math.round(x.i*100),0)).toBe(saldo*100);
      expect(versamento.some(x=>x.t==="1001" && x.i<0)).toBe(true);
      const aggiungi = (giorno:string, righe:Scrittura["contabilita_righe"]) => {
        scritture.push({id:String(scritture.length),numero:scritture.length+1,esercizio:Number(giorno.slice(0,4)),data_registrazione:giorno,origine:"test",causale:"test",descrizione:null,documento_numero:null,documento_data:null,storno_di:null,
          contabilita_righe:righe.map((r,i)=>({...r,riga:i+1,dare:r.dare??0,avere:r.avere??0}))});
      };
      aggiungi(data,righe);
      // Solo per questa simulazione la ripartizione è quella osservata sui conti campione.
      const pagamento = mese===12?"2027-01-16":"2026-"+(mese+1)+"-16";
      aggiungi(pagamento,[...versamento.map<Scrittura["contabilita_righe"][number]>((x,i)=>({riga:i,conto_id:["DM10","CXX"].includes(x.t)?"13.20":"13.12",dare:Math.max(x.i,0),avere:Math.max(-x.i,0),descrizione:null})),
        {riga:99,conto_id:"06.01",dare:0,avere:saldo,descrizione:null}]);
    }
    const totale = (codice:string) => mastrino(scritture,codice).saldo;
    expect(totale("30.10")).toBeCloseTo(3*costi[0]);
    expect(totale("30.11")).toBeCloseTo(3*costi[3]);
    expect(totale("13.31")).toBeCloseTo(-3*(costi[0]-costi[1]-costi[2]-costi[4]));
    expect(totale("13.30")).toBeCloseTo(-3*costi[4]);
    expect(totale("06.01")).toBeCloseTo(-3*saldo);
    expect(mastrino(scritture.filter(s=>s.esercizio===2027),"06.01").saldo).toBe(-saldo);
    expect([...Object.keys(conti),"06.01"].reduce((s,c)=>s+totale(c),0)).toBeCloseTo(0);
  } finally { await db.close(); }
},30000);

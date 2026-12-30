import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect,it } from "vitest";
import { PROFILI_OPERATIVI } from "@/lib/campo/moduliPreset";

it("installa i profili senza sovrascrivere personalizzazioni o pubblicare bozze",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create table companies(id int primary key);
      create table giornale_lavori(id int primary key);
      insert into companies values (1),(2);
      insert into giornale_lavori values (1);
      create table moduli_cantiere_libreria(codice text unique,tipo text,nome text,descrizione text,schema jsonb,ordine integer,di_sistema boolean);`);
    const sql=["20300203102000_profili_operativi","20300203103000_preferenze_documenti_cantiere"].map(f=>readFileSync("supabase/migrations/"+f+".sql","utf8")).join("\n");
    await db.exec(sql);
    expect((await db.query("select codice,schema from moduli_cantiere_libreria order by ordine")).rows).toEqual(PROFILI_OPERATIVI.map(p=>({codice:p.id,schema:p.schema})));
    await db.exec("update companies set giornale_cliente_default=true where id=1;update moduli_cantiere_libreria set nome='Personalizzato' where codice='posa_misura'");
    await db.exec(sql);
    expect((await db.query("select nome from moduli_cantiere_libreria where codice='posa_misura'")).rows[0]).toEqual({nome:"Personalizzato"});
    expect((await db.query("select giornale_cliente_default from companies order by id")).rows).toEqual([{giornale_cliente_default:true},{giornale_cliente_default:false}]);
    expect((await db.query("select versioni_rapportini from giornale_lavori")).rows[0]).toEqual({versioni_rapportini:{}});
  }finally{await db.close();}
},60000);

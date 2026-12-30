import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {expect,it} from "vitest";

it("registro immutabile, riferimenti verificati per riga, azienda e revisione",async()=>{
  const db=new PGlite();
  const [azienda,ordine,pianta,riga,autore,altro]=[1,2,3,4,5,6].map(i=>"'00000000-0000-4000-8000-00000000000"+i+"'");
  try{
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql as $$select ${autore}::uuid$$;
      create function public.get_my_company_id() returns uuid language sql as $$select current_setting('test.azienda')::uuid$$;
      create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('test.letto')::boolean$$;
      create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select current_setting('test.scrivi')::boolean$$;
      create function public.commercial_ancestor_access(uuid,jsonb,text) returns boolean language sql as $$select true$$;
      create table orders(id uuid primary key,company_id uuid);
      create table order_items(id uuid,order_id uuid);
      create table planimetrie(id uuid,order_id uuid,company_id uuid,deleted_at timestamp);
      create table planimetrie_versioni(planimetria_id uuid,company_id uuid,numero integer,quantita jsonb);
      grant select on all tables in schema public to authenticated;
      insert into orders values (${ordine},${azienda});
      insert into order_items values (${riga},${ordine});
      insert into planimetrie values (${pianta},${ordine},${azienda},null);
      insert into planimetrie_versioni values (${pianta},${azienda},2,'{"area":{"valore":40}}');
    `);
    const sql=readFileSync("supabase/migrations/20300206213000_planimetria_riscontri_storici.sql","utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`set role authenticated;set test.azienda=${azienda};set test.letto=false;set test.scrivi=true;`);
    const inserisci=`insert into planimetria_riscontri_storici(company_id,order_id,riga_id,planimetria_id,versione,chiave,motivazione,confermato)
      values(${azienda},${ordine},${riga},${pianta},2,'area','Verifica disegno allegato',true)`;
    await db.exec(inserisci);
    await db.exec(inserisci.replace("true)","false)"));
    const leggi=()=>db.query("select confermato from planimetria_riscontri_storici order by creato");
    expect((await leggi()).rows).toEqual([{confermato:true},{confermato:false}]);
    for(const comando of [inserisci.replace("area","inesistente"),inserisci.replace(",2,",",1,"),inserisci.replace(riga,altro),
      inserisci.replace("confermato)","confermato,autore)").replace("true)","true,"+altro+")"),
      "delete from planimetria_riscontri_storici","update planimetria_riscontri_storici set confermato=true"]){
      await expect(db.exec(comando)).rejects.toThrow();
    }
    await db.exec("set test.letto=true");
    await expect(db.exec(inserisci)).rejects.toThrow();
    await db.exec("set test.letto=false;set test.scrivi=false");
    await expect(db.exec(inserisci)).rejects.toThrow();
    await db.exec("set test.scrivi=true;set test.azienda="+altro);
    await expect(db.exec(inserisci)).rejects.toThrow();
    expect((await leggi()).rows).toHaveLength(0);
  }finally{await db.close();}
},60000);

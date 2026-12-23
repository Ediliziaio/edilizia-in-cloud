// @vitest-environment node
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {it,expect} from "vitest";

const file="20291229185600_attivita_collegamenti.sql";
const sql=(dir:string)=>readFileSync("supabase/"+dir+"/"+file,"utf8");
const id=(n:number)=>"00000000-0000-4000-8000-00000000000"+n;
it("valida i collegamenti, le autorizzazioni e il ripristino senza perdere riferimenti",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${id(1)}'::uuid$$;
    create function get_effective_company_id() returns uuid language sql as $$select auth.uid()$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function e_amministratore_di(uuid) returns boolean language sql as $$select true$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select false$$;
    create table suppliers(company_id uuid,id uuid,name text,is_active bool,created_at timestamptz default now());
    insert into suppliers values(auth.uid(),'${id(2)}','Porte',true),('${id(3)}','${id(4)}','Altra',true),(auth.uid(),'${id(5)}','Vecchia',false);
    create table tasks(id uuid primary key,company_id uuid,source_kind text,source_id uuid,order_id uuid,updated_at timestamptz,
      activity_scope text,completed_at timestamptz,is_recurring bool,parent_task_id uuid,bloccata_da_task_id uuid);
    create table orders(id uuid,company_id uuid,deleted_at timestamptz,workflow_kind text);
    create table task_source_checks(task_id uuid);create table task_attachments(task_id uuid);
    create table task_dependencies(task_id uuid,depends_on_id uuid);
    insert into orders values ('${id(6)}',auth.uid()),('${id(7)}',auth.uid());
    insert into tasks(id,company_id,activity_scope,updated_at,order_id) values(auth.uid(),auth.uid(),'ufficio','2026-01-01','${id(6)}');`);
    await db.exec(sql("migrations"));
    await db.exec(readFileSync("supabase/migrations/20300108113000_attivita_collegamenti_cantiere.sql","utf8"));
    for (const [table,cols] of Object.entries({
      appointments:"appointment_date date,title text,assigned_to uuid",
      surveys:"code text,address text,deleted_at timestamptz",
      scadenze:"due_date date,description text",
      invoice_payments:"payment_date date,reference text,invoice_id uuid",
      signature_requests:"status text,order_id uuid,categoria text default 'verbale_consegna'",
      fatture_ricevute:"numero_fattura text",
      ai_fish_calls:"direction text",
      whatsapp_messages:"direction text",
      mezzi:"nome text,targa text,deleted_at timestamptz",
      subappaltatori_sicurezza:"ragione_sociale text,tipo_lavori text",
      supplier_rfqs:"rfq_number text,titolo text",
      pos_documents:"indirizzo_cantiere text",
      documenti_fiscali:"tipo text,numero text,cliente_snapshot jsonb,deleted_at timestamptz",
    })) {
      await db.exec(`create table ${table}(company_id uuid,id uuid,created_at timestamptz default now(),${cols});
        insert into ${table}(company_id,id) values(auth.uid(),auth.uid())`);
      const result=await db.query("select attivita_collegamenti(auth.uid(),$1)->0->>'id' as id",[table]);
      expect(result.rows).toEqual([{id:id(1)}]);
    }
    const ref={kind:"suppliers",id:id(2)};
    const set=(items:unknown[])=>db.query("update tasks set linked_documents=$1::jsonb",[JSON.stringify(items)]);
    await set([ref]);
    await expect(set([ref,ref])).rejects.toThrow();
    await expect(set([{...ref,id:id(4)}])).rejects.toThrow();
    await expect(set([{...ref,id:id(5)}])).rejects.toThrow();
    await expect(set([{...ref,kind:"tasks"}])).rejects.toThrow();
    await expect(set([{...ref,label:"Privato"}])).rejects.toThrow();
    await expect(db.exec("update tasks set source_kind='suppliers',source_id='"+id(2)+"'")).rejects.toThrow();
    await db.exec(sql("rollback"));
    await db.exec(sql("migrations"));
    expect((await db.query("select linked_documents from tasks")).rows).toEqual([{linked_documents:[ref]}]);
    const move=()=>db.exec(`select attivita_sposta(auth.uid(),auth.uid(),'${id(6)}','${id(7)}','2026-01-01')`);
    await expect(move()).rejects.toThrow();
    await db.exec("create or replace function e_amministratore_di(uuid) returns boolean language sql as $$select false$$");
    await expect(db.exec("select attivita_collegamenti(auth.uid(),'suppliers')")).rejects.toThrow();
    await set([]);
    await expect(move()).rejects.toThrow();
    await db.exec("create or replace function e_amministratore_di(uuid) returns boolean language sql as $$select true$$;insert into task_dependencies values(auth.uid(),auth.uid())");
    await expect(move()).rejects.toThrow();
    await db.exec("delete from task_dependencies");
    await move();
    expect((await db.query("select order_id from tasks")).rows).toEqual([{order_id:id(7)}]);
    await expect(move()).rejects.toThrow();
  }finally{await db.close();}
},30000);

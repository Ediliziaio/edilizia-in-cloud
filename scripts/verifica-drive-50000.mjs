// Offline, con PostgreSQL in memoria e ruoli sintetici. Nessuna connessione esterna.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
try {
  await db.exec(`create role anon;
create role authenticated;
create role service_role;
create table media_library_files(id uuid,name text,folder_id uuid);
alter table media_library_files enable row level security;
create table orders_visibili(id uuid primary key,company_id uuid,deleted_at timestamptz,order_code text);
insert into orders_visibili select md5(i::text)::uuid,md5(case when i=251 then 'other' else 'demo' end)::uuid,case when i=252 then now() end,'C'||i from generate_series(1,252) i;
create table order_attachments(id uuid primary key,order_id uuid,file_name text,file_type text,file_size bigint,file_url text,created_at timestamptz,uploaded_by uuid,access_scope text);
insert into order_attachments select md5(i::text)::uuid,md5((1+(i-1)%250)::text)::uuid,'file'||i,'pdf',123,'demo',now()-(i/100)*interval '1 minute',null,'ok' from generate_series(1,50000)i;
insert into order_attachments select gen_random_uuid(),md5(i::text)::uuid,'hidden','pdf',1,'demo',now(),null,'ok' from generate_series(250,252)i;
create index on order_attachments(created_at desc,id);
create index on order_attachments(order_id);
alter table order_attachments enable row level security;
create policy read_rules on order_attachments for select to authenticated using (file_name<>'hidden' or order_id<>md5('250')::uuid);
grant select on orders_visibili,order_attachments to authenticated;
alter table order_attachments add column visible_to_customer boolean default false;
create schema private;
create function private.office_attachment_allowed(uuid,text) returns boolean language sql stable as $$ select $2 <> 'negato' and $1<>md5('253')::uuid $$;
create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select coalesce(current_setting('demo.external',true),'')='yes' $$;
grant usage on schema private to authenticated;
create policy office_attachment_read on order_attachments for select to authenticated using(false);
create policy office_attachment_scope on order_attachments as restrictive for select to authenticated using(false);
create policy office_attachment_write_guard on order_attachments as restrictive for all to authenticated using(false) with check(false);
${['office_attachment_read','office_attachment_scope','office_attachment_write_guard'].map(n=>'alter policy '+n+' on order_attachments using(private.office_attachment_allowed(order_id,access_scope) and (not utente_e_cliente_esterno() or visible_to_customer));').join('')}
update order_attachments set access_scope='riservato',visible_to_customer=true where file_name<>'hidden';
update order_attachments set access_scope='negato' where file_name='hidden';
analyze order_attachments;`);
  for (const [nome,file] of [
    ["precedente","20290901659000_drive_allegati_pagine_a_cursore.sql"],
    ["nuova","20291215191000_drive_commesse_codici_pagina.sql"]
  ]) {
  console.log(nome);
  await db.exec(readFileSync(new URL("../supabase/migrations/"+file,import.meta.url),"utf8").split("-- DRIVE VECTORS")[0]);
  await db.exec("set role authenticated");
  const prime=[],letture=[];
  for(let giro=0;giro<4;giro++){
  const t=performance.now();
  const res=await db.query("select * from drive_allegati_commesse_pagina(md5('demo')::uuid,null,null,50)");
  if(giro) prime.push(performance.now()-t);
  if(res.rows.length!==50) throw Error("Prima pagina incompleta");
  const start=performance.now();
  await db.exec(`do $$
declare dt timestamptz; prev uuid; n int=0; r record; seen int;
begin
loop
 seen=0;
 for r in select * from drive_allegati_commesse_pagina(md5('demo')::uuid,dt,prev,500) loop
 if r.file_name='hidden' or r.order_code is null or r.created_at>dt or (r.created_at=dt and r.id<=prev) then raise exception 'invalid results'; end if;
 dt=r.created_at;prev=r.id;seen=seen+1;n=n+1;
 end loop;
 exit when seen<500;
end loop;
if n<>50000 then raise exception 'wrong number %',n;end if;
raise notice 'verified % unique documents',n;end $$;`);
  if(giro) letture.push(performance.now()-start);
  }
  console.log("Cursore globale, mediana di 3 prove (ms)",{prima:prime.sort((a,b)=>a-b)[1],completa:letture.sort((a,b)=>a-b)[1]});
  console.time("Lettura per commessa in serie");
  await db.exec(`do $$
  declare ordini uuid[]; gruppo uuid[]; i int; ultimo uuid; commessa uuid; r record; n int=0; letti int;
  begin
    select array_agg(id order by id) into ordini from orders_visibili where company_id=md5('demo')::uuid and deleted_at is null;
    for i in 0..7 loop
      gruppo=case when i=0 then ordini[1:6] else ordini[7+35*(i-1):6+35*i] end;
      ultimo=null;commessa=null;
      loop
        letti=0;
        for r in select * from order_attachments where order_id=any(gruppo) and created_at<=now() and (commessa is null or order_id>commessa or (order_id=commessa and id>ultimo)) order by order_id,id limit 500 loop
          if (r.order_id,r.id)<=(commessa,ultimo) or r.file_name='hidden' then raise exception 'Unexpected attachment';end if;
          ultimo=r.id;commessa=r.order_id;n=n+1;letti=letti+1;
        end loop;
        exit when letti<500;
      end loop;
    end loop;
    if n<>50000 then raise exception 'Expected 50000, got %',n;end if;
  end $$;`);
  console.timeEnd("Lettura per commessa in serie");
  if(nome==="nuova"){
    console.time("RPC storico");
    await db.exec(`do $$
    declare ids uuid[]; prev uuid; ord uuid; r record; n int=0; letti int;
    begin
      for ids in select array_agg(md5(i::text)::uuid) from generate_series(1,252)i group by (i-1)/36 loop
        prev=null;ord=null;
        loop
          letti=0;
          for r in select * from drive_storico_gruppo(md5('demo')::uuid,ids,now(),ord,prev) loop
            if (r.order_id,r.id)<=(ord,prev) or r.file_name='hidden' then raise exception 'Unexpected attachment';end if;
            prev=r.id;ord=r.order_id;n=n+1;letti=letti+1;
          end loop;
          exit when letti<500;
        end loop;
      end loop;
      if n<>50000 or nullif(current_setting('drive.candidates',true),'') is not null then raise exception 'RPC error %',n;end if;
    end $$;`);
    console.timeEnd("RPC storico");
  }
  await db.exec("reset role");
  }
  await db.exec(`
    alter table media_library_files add column created_by text;
    insert into media_library_files(id,name,created_by) values (md5('mine')::uuid,'file.pdf','authenticated'),(md5('other')::uuid,'privato.pdf','other');
    grant select on media_library_files to authenticated;
    create policy own_files on media_library_files using(created_by=current_user) with check(created_by=current_user);
    set role authenticated;
    do $$ begin
      update media_library_files set trashed_at=now(),name='nuovo.pdf';
      if (select count(*) from media_library_files where trashed_at is not null and name='nuovo.pdf')<>1 then raise exception 'trash failure'; end if;
      update media_library_files set trashed_at=null;
    end $$;
    reset role;
    do $$ begin
      if exists(select from media_library_files where trashed_at is not null or (created_by='other' and name<>'privato.pdf')) then raise exception 'restore or isolation failure';end if;
    end $$;
  `);
  console.log("Rinomina, cestino, ripristino e isolamento verificati");
} finally { await db.close(); }

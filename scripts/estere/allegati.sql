-- Solo replica demo. Un allegato immutabile per formato e ricevuta.
create table if not exists public.estere_allegati(
 company_id uuid not null, ricevuta uuid not null references public.fatture_ricevute(id),
 formato text not null check(formato in ('pdf','xml')),
 contenuto bytea not null check(octet_length(contenuto) between 1 and 32000000),
 impronta text generated always as (encode(sha256(contenuto),'hex')) stored,
 primary key(company_id,ricevuta,formato), unique(company_id,impronta)
);
alter table public.estere_allegati enable row level security;
revoke all on public.estere_allegati from public,anon,authenticated;
grant select,insert on public.estere_allegati to authenticated;
drop policy if exists visibili on public.estere_allegati;
create policy visibili on public.estere_allegati for select to authenticated using (
 exists(select from public.estere_pilota p where p.company_id=estere_allegati.company_id and p.operatore=auth.uid())
 and public.puo_gestire_documento_fiscale(company_id,'integrazione_beni_ue')
 and exists(select from public.fatture_ricevute f where f.company_id=estere_allegati.company_id and f.id=ricevuta
 )
);
drop policy if exists inserimento on public.estere_allegati;
create policy inserimento on public.estere_allegati for insert to authenticated with check (
 exists(select from public.estere_pilota p where p.company_id=estere_allegati.company_id and p.operatore=auth.uid())
 and public.puo_gestire_documento_fiscale(company_id,'integrazione_beni_ue')
 and exists(select from public.fatture_ricevute f where f.company_id=estere_allegati.company_id and f.id=ricevuta
 and f.note_interne ~ '^Pilota · SHA256 PDF [a-f0-9]{64} XML [a-f0-9]{64}$'
 and split_part(f.note_interne,' ',case formato when 'xml' then 7 else 5 end)=encode(sha256(contenuto),'hex'))
);
create or replace function public.estere_con_allegati(p_company uuid,p_pdf jsonb,p_xml jsonb,p_piva text,p_conferma boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb; v uuid; a bytea; b bytea;
begin
 r:=public.estere_coppia(p_company,p_pdf-'base64',p_xml-'base64',p_piva,p_conferma);
 if p_conferma is not true or r->>'stato'<>'Importata' then return r; end if;
 v:=(r->>'id')::uuid;
 a:=decode(p_pdf->>'base64','base64'); b:=decode(p_xml->>'base64','base64');
 if (substring(a from 1 for 5)=convert_to('%PDF-','UTF8') and encode(sha256(a),'hex')=p_pdf->>'hash'
 and encode(sha256(b),'hex')=p_xml->>'hash' and octet_length(b)>0) is not true then raise exception 'Allegati non coerenti'; end if;
 insert into public.estere_allegati(company_id,ricevuta,formato,contenuto) values(p_company,v,'pdf',a),(p_company,v,'xml',b);
 return r;
end $$;
create or replace function public.estere_scarica(p_company uuid,p_id uuid,p_tipo text)
returns text language sql stable security invoker set search_path=public,pg_temp as $$
 select encode(contenuto,'base64') from public.estere_allegati where company_id=p_company and ricevuta=p_id and formato=p_tipo
$$;
revoke all on function public.estere_con_allegati(uuid,jsonb,jsonb,text,boolean),public.estere_scarica(uuid,uuid,text) from public,anon;
grant execute on function public.estere_con_allegati(uuid,jsonb,jsonb,text,boolean),public.estere_scarica(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';

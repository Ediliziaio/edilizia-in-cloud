-- Solo clone pilota dopo allegati.sql. Nessun invio, nessuna integrazione automatica.
begin;
drop policy if exists inserimento_pdf_servizio on public.estere_allegati;
create policy inserimento_pdf_servizio on public.estere_allegati for insert to authenticated with check (
 formato='pdf' and exists(select from public.estere_pilota p where p.company_id=estere_allegati.company_id and p.operatore=auth.uid())
 and public.puo_gestire_documento_fiscale(company_id,'integrazione_servizi_estero')
 and exists(select from public.fatture_ricevute f where f.company_id=estere_allegati.company_id and f.id=ricevuta
 and f.note_interne='Pilota · SHA256 PDF '||encode(sha256(contenuto),'hex'))
);
create or replace function public.estere_pdf_servizio(p_company uuid,p_pdf text,p_hash text,p_dati jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 n text:=upper(trim(p_dati->>'numero_fattura'));
 giorno date:=(p_dati->>'data_fattura')::date;
 paese text:=p_dati->>'cedente_paese';
 base numeric:=(p_dati->>'totale_documento')::numeric;
 originale bytea;
 ricevuta_id uuid;
begin
 if not exists(select from public.estere_pilota where company_id=p_company and operatore=auth.uid())
 or not exists(select from public.companies where id=p_company and billing_mode='native' and billing_mode_set_at is not null)
 or public.puo_gestire_documento_fiscale(p_company,'integrazione_servizi_estero') is not true
 or public.puo_gestire_documento_fiscale(p_company,'integrazione_beni_ue') is not true then raise exception 'Pilota non abilitato';end if;
 if (n ~ '^FBADS-[A-Z0-9_-]+$' and paese ~ '^[A-Z]{2}$' and paese not in ('IT','XX','ZZ')
 and isfinite(giorno) and giorno<=current_date and base>0 and base<1000000000 and round(base,2)=base
 and trim(p_dati->>'cedente_piva')<>'' and trim(p_dati->>'cedente_ragione_sociale')<>''
 and trim(p_dati->>'cedente_indirizzo')<>'' and trim(p_dati->>'cedente_comune')<>''
 and length(p_pdf) between 8 and 42666668) is not true then raise exception 'Verifica i dati del PDF'; end if;
 originale:=decode(p_pdf,'base64');
 if substring(originale from 1 for 5) is distinct from convert_to('%PDF-','UTF8') or encode(sha256(originale),'hex') is distinct from p_hash then raise exception 'Originale incoerente'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||n,0));
 if exists(select from public.fatture_ricevute where company_id=p_company and
 (upper(trim(numero_fattura))=n or position(p_hash in note_interne)>0)) then raise exception 'Originale già presente, ricontrolla il registro'; end if;
 insert into public.fatture_ricevute(company_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento,note_interne,cedente_indirizzo,cedente_cap,cedente_comune)
 values(p_company,p_dati->>'cedente_ragione_sociale',p_dati->>'cedente_piva',paese,n,giorno,base,0,base,'TD01','Pilota · SHA256 PDF '||p_hash,p_dati->>'cedente_indirizzo',p_dati->>'cedente_cap',p_dati->>'cedente_comune') returning id into ricevuta_id;
 insert into public.estere_allegati(company_id,ricevuta,formato,contenuto) values(p_company,ricevuta_id,'pdf',originale);
 return ricevuta_id;
end $$;
revoke all on function public.estere_pdf_servizio(uuid,text,text,jsonb) from public,anon;
grant execute on function public.estere_pdf_servizio(uuid,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

-- Vincolo solo per la demo. Una collisione storica interrompe l'installazione.
begin;
do $$ begin
 if not exists(select from public.companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
end $$;
create unique index if not exists estere_demo_una_integrazione
on public.documenti_fiscali(company_id,fattura_ricevuta_id)
where company_id='d3000000-0000-4000-a000-000000000001'
and fattura_ricevuta_id is not null and deleted_at is null
and tipo in ('integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue');
commit;

# Permessi applicati al ramo di staging

Le due migrazioni seguenti sono specifiche per il ramo di test mcp-personale-1512. Il codice SQL è riportato per tracciabilità e non fa parte delle migrazioni automatiche di produzione. Il controllo delle righe resta affidato alle policy RLS.

## staging_lettura_ricezioni_e_settore

```sql
do $guard$
begin
  if (select count(*) from pg_class where oid in ('public.companies'::regclass,'public.goods_receipts'::regclass,'public.purchase_order_items'::regclass) and relrowsecurity) <> 3 then
    raise exception 'RLS mancante';
  end if;
end $guard$;
grant update(vertical_key,vertical,onboarding_vertical_completed) on public.companies to authenticated;
grant select(id,company_id,description,sku,unit_of_measure,destinazioni_previste,sort_order) on public.purchase_order_items to authenticated;
grant select(id,order_item_id,company_id,supplier_id,receipt_date,quantity_received,ddt_number,ddt_photo_url,received_by,notes,quality_check_status,quality_notes,created_at,updated_at,warehouse_id,ddt_ricezione_id) on public.goods_receipts to authenticated;
notify pgrst,'reload schema';
```

## staging_misure_e_passaggi_onboarding

```sql
do $guard$
begin
 if exists(select from pg_class where oid in ('public.purchase_order_items'::regclass,'public.company_onboarding_completions'::regclass) and not relrowsecurity) then raise exception 'RLS mancante'; end if;
end $guard$;
grant select(riferimento,misure) on public.purchase_order_items to authenticated;
create policy completamento_utente_corrente on public.company_onboarding_completions as restrictive for insert to authenticated
  with check (completed_by = (select auth.uid()) or public.has_role((select auth.uid()),'super_admin'::public.app_role));
grant insert(company_id,step_id,completed_by) on public.company_onboarding_completions to authenticated;
notify pgrst,'reload schema';
```

## staging_confronto_misure_ordine

```sql
do $guard$
begin
 if not (select relrowsecurity from pg_class where oid='public.order_items'::regclass) then raise exception 'RLS mancante'; end if;
end $guard$;
grant select(gruppo_id,measure_status) on public.order_items to authenticated;
notify pgrst,'reload schema';
```

La pagina del DDT legge le sole colonne necessarie mediante useRigheOrdineDDT. Le autorizzazioni per prezzi, sconti e margini restano quelle precedenti. L’accesso a Paghe è stato attivato per due ore esclusivamente sull’azienda sintetica, senza cambiare il piano o i permessi di altre aziende.

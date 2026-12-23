-- I file dei clienti (carte d'identità, codici fiscali…) seguono i permessi della loro tabella
-- (22/12/2026).
--
-- Le regole del bucket customer-documents guardavano solo la cartella: bastava essere dell'azienda,
-- o avere una riga qualsiasi in multi_company_access, anche sospesa o scaduta. La tabella
-- customer_documents invece chiede «Vedi clienti» per leggere e «Modifica clienti» per scrivere:
-- chi non li aveva vedeva zero righe ma poteva aprire, caricare e cancellare i file.
--
-- Adesso:
--   · legge chi ha «Vedi clienti» o «Modifica clienti» nell'azienda della cartella;
--   · legge anche chi vede una commessa di quel cliente, ma solo i documenti personali che la
--     commessa già gli mostra (documenti_cliente_della_commessa, 18/09/2026), non i contratti;
--   · carica e cancella solo chi ha «Modifica clienti».
-- Utenti bloccati, clienti esterni e accessi multi-azienda non attivi restano fuori:
-- lo controllano has_permission_for_company e puo_vedere_commessa.
--
-- Il file si carica PRIMA della riga che lo cita: per chi modifica i clienti la riga non serve.

set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function private.documento_cliente_accesso(p_percorso text, p_scrittura boolean)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_azienda uuid := public.azienda_del_percorso(p_percorso);
  v_utente uuid := auth.uid();
begin
  if v_azienda is null or v_utente is null then
    return false;
  end if;
  if public.has_permission_for_company(v_utente, 'can_edit_customers', v_azienda) then
    return true;
  end if;
  if p_scrittura is distinct from false then
    return false;
  end if;
  if public.has_permission_for_company(v_utente, 'can_view_customers', v_azienda) then
    return true;
  end if;
  return exists (
    select 1
      from public.customer_documents d
      join public.orders o on o.customer_id = d.customer_id and o.company_id = d.company_id
     where d.company_id = v_azienda
       and p_percorso in (d.file_path, d.thumb_path)
       and d.document_type in ('identity', 'fiscal_code', 'other')
       and public.puo_vedere_commessa(o.id)
  );
end;
$$;
revoke all on function private.documento_cliente_accesso(text, boolean) from public, anon;
grant execute on function private.documento_cliente_accesso(text, boolean) to authenticated;

drop policy if exists customer_documents_storage_read on storage.objects;
create policy customer_documents_storage_read on storage.objects
  for select to authenticated
  using (bucket_id = 'customer-documents' and private.documento_cliente_accesso(name, false));

drop policy if exists customer_documents_storage_insert on storage.objects;
create policy customer_documents_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'customer-documents' and private.documento_cliente_accesso(name, true));

drop policy if exists customer_documents_storage_delete on storage.objects;
create policy customer_documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'customer-documents' and private.documento_cliente_accesso(name, true));

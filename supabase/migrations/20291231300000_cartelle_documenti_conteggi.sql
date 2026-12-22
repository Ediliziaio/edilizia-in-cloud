-- Cartelle documenti (Impostazioni): quanti allegati ha ogni cartella, in una lettura sola.
--
-- Prima la pagina faceva un conteggio per cartella passando dalle regole di riga di
-- order_attachments: ogni documento ripassava i controlli di permesso (qualche millisecondo l'uno) e ogni
-- giro ricontrollava anche tutte le commesse. Sulla demo, 3.199 documenti in 20 cartelle: oltre 15 secondi.
--
-- Qui il permesso si controlla una volta: lo stesso della regola «Cartelle documenti: gestione». A chi non
-- ce l'ha risponde 42501 e la pagina torna al conteggio di prima, coi documenti che può vedere.
-- Escono solo numeri, mai nomi: chi archivia una cartella deve sapere quanti documenti ci sono davvero,
-- anche quelli che non può aprire.
create or replace function public.cartelle_documenti_conteggi(p_company uuid)
returns table (folder_id uuid, documenti bigint)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null
     or coalesce(public.utente_bloccato(), false)
     or not coalesce(public.user_can_access_company(p_company), false)
     or not coalesce(public.has_permission(auth.uid(), 'can_edit_settings_orders'::text), false) then
    raise exception 'Non hai il permesso di gestire le cartelle dei documenti.' using errcode = '42501';
  end if;
  return query
    select f.id, count(o.id)
      from public.order_document_folders f
      left join public.order_attachments a on a.folder_id = f.id
      left join public.orders o on o.id = a.order_id and o.company_id = p_company
     where f.company_id = p_company
     group by f.id;
end $fn$;

revoke all on function public.cartelle_documenti_conteggi(uuid) from public, anon;
grant execute on function public.cartelle_documenti_conteggi(uuid) to authenticated;

notify pgrst, 'reload schema';

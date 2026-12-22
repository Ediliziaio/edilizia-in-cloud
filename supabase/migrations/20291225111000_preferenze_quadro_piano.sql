-- Nessun dato economico. Aggiorna solo la chiave del modello richiesto.
alter table public.company_commesse_generali_settings
  add column if not exists quadro_piano jsonb not null default '{}'::jsonb;

create or replace function public.salva_quadro_piano(p_company_id uuid, p_modello text, p_vista text, p_base text, p_iva boolean, p_picco boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id) is not true then
    raise exception 'Impostazioni riservate' using errcode = '42501';
  end if;
  if (p_modello in ('appalto','sviluppo','compravendita') and p_vista in ('classica','tutte','previsto','stima','reale')
      and p_base in ('costi','ricavi') and p_iva is not null and p_picco is not null) is not true then
    raise exception 'Scelta non valida' using errcode = '22023';
  end if;
  update public.company_commesse_generali_settings
  set quadro_piano = quadro_piano || jsonb_build_object(p_modello, jsonb_build_object('vista',p_vista,'base',p_base,'iva',p_iva,'picco',p_picco)),
      updated_by = auth.uid(), updated_at = now()
  where company_id = p_company_id;
  if not found then raise exception 'Configura prima le commesse generali'; end if;
end $$;
revoke all on function public.salva_quadro_piano(uuid,text,text,text,boolean,boolean) from public, anon;
grant execute on function public.salva_quadro_piano(uuid,text,text,text,boolean,boolean) to authenticated;

-- ============================================================================
-- L'accordo del fornitore, confermato da una persona (30/11/2026)
-- ----------------------------------------------------------------------------
-- `accordi_fornitori_proposte` calcola la proposta; qui la si scrive. Sono due
-- funzioni separate di proposito: la proposta si può guardare quante volte si
-- vuole senza che cambi niente, e la scrittura ha bisogno di un clic.
--
-- Una sola chiamata può confermare più fornitori (l'elenco «fornitori senza
-- accordo» permette di selezionarne diversi), ed è tutto o niente: se un
-- fornitore dell'elenco non è di questa azienda o i giorni non sono
-- plausibili, non si scrive nemmeno il primo.
-- ============================================================================

create or replace function public.accordi_fornitori_conferma(
  p_company_id uuid,
  p_accordi    jsonb
) returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_e      jsonb;
  v_id     uuid;
  v_gg     integer;
  v_fm     boolean;
  v_met    text;
  v_fatti  integer := 0;
begin
  perform public.assert_company_access(p_company_id);
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.e_amministratore_di(p_company_id)
          or public.puo_gestire_documento_fiscale(p_company_id, 'fattura')
          or public.puo_vedere_costi(p_company_id)) then
    raise exception 'Non hai il permesso di scrivere gli accordi di pagamento dei fornitori.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_accordi, 'null'::jsonb)) <> 'array' then
    raise exception 'Serve un elenco di accordi.';
  end if;

  for v_e in select e from jsonb_array_elements(p_accordi) as t(e) loop
    v_id := nullif(v_e->>'fornitore_id', '')::uuid;
    if v_id is null then
      raise exception 'Un accordo è senza fornitore.';
    end if;
    v_gg  := nullif(v_e->>'giorni', '')::integer;
    v_fm  := coalesce((v_e->>'fine_mese')::boolean, false);
    v_met := nullif(v_e->>'metodo', '');

    -- I limiti servono a fermare un refuso, non a discutere con la persona:
    -- l'accordo lo decide lei, e può sempre cambiarlo dalla scheda fornitore.
    if v_gg is null or v_gg < 0 or v_gg > 365 then
      raise exception 'I giorni dell''accordo devono stare fra 0 e 365 (ricevuto: %).',
        coalesce(v_gg::text, 'niente');
    end if;
    if v_met is not null
       and v_met not in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro') then
      raise exception 'Metodo di pagamento sconosciuto: %.', v_met;
    end if;

    update public.suppliers s
       set termini_giorni    = v_gg,
           termini_fine_mese = v_fm,
           payment_method    = coalesce(v_met, s.payment_method),
           updated_at        = now()
     where s.id = v_id and s.company_id = p_company_id;
    if found then
      v_fatti := v_fatti + 1;
    else
      raise exception 'Fornitore non trovato in questa azienda.';
    end if;
  end loop;

  return v_fatti;
end
$$;

comment on function public.accordi_fornitori_conferma(uuid, jsonb) is
  'Scrive l''accordo di pagamento di uno o più fornitori, tutto o niente. È il gesto di una persona: la proposta di accordi_fornitori_proposte non arriva qui da sola, e i limiti (0-365 giorni, metodi noti) fermano un refuso, non la volontà di chi conferma.';

revoke all on function public.accordi_fornitori_conferma(uuid, jsonb) from public, anon;
grant execute on function public.accordi_fornitori_conferma(uuid, jsonb) to authenticated, service_role;

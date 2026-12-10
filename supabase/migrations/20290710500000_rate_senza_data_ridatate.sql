-- ============================================================================
-- Le rate aperte senza data: ridatate, con l'anteprima prima (30/11/2026)
-- ----------------------------------------------------------------------------
-- `rate_pagamento_da_xml` e l'accordo del fornitore danno la scadenza alle
-- rate NUOVE. Quelle già aperte senza data restano dove sono: su Impresa
-- Vulcano sono 98 rate per 147.424,82 €, che non cadono in nessun mese dello
-- scadenzario e non si vedono nei totali.
--
-- Questa funzione le ripassa, una fattura alla volta, nello stesso ordine del
-- lettore: prima quello che la fattura dichiara a parole, poi l'accordo del
-- fornitore — che c'è solo se una persona l'ha confermato.
--
-- Due cose non cambiano MAI:
--  · il totale dovuto — la prima rata prende tutto l'importo aperto senza
--    data e le eventuali altre si stornano, quindi la somma è identica al
--    centesimo;
--  · l'identità della prima rata — viene aggiornata, non ricreata, così
--    nessun collegamento già fatto (quote di banca, prima nota) si rompe.
--
-- Con `p_applica` false (il predefinito) non scrive niente: è l'anteprima che
-- la persona guarda prima di decidere. È lo stesso schema di
-- `rate_fornitori_ridata_da_causale`.
-- ============================================================================

create or replace function public.rate_fornitori_ridata_senza_data(
  p_company_id uuid,
  p_supplier   uuid    default null,
  p_applica    boolean default false
) returns table(
  fattura       text,
  fornitore     text,
  fornitore_id  uuid,
  rate_prima    integer,
  rate_dopo     integer,
  importo       numeric,
  scadenza      date,
  fonte         text,
  gia_pagata    boolean,
  perche        text,
  applicato     boolean
)
language plpgsql
security definer
set search_path to ''
as $$
declare
  f        record;
  v_piano  jsonb;
  v_imm    jsonb;
  v_scad   date;
  v_fonte  text;
  v_gia    boolean;
  v_perche text;
  v_met    text;
begin
  perform public.assert_company_access(p_company_id);
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.e_amministratore_di(p_company_id)
          or public.puo_gestire_documento_fiscale(p_company_id, 'fattura')
          or public.puo_vedere_costi(p_company_id)) then
    raise exception 'Non hai il permesso di cambiare le scadenze delle rate fornitore.'
      using errcode = '42501';
  end if;

  for f in
    select r.fattura_ricevuta_id fid,
           fr.numero_fattura, fr.data_fattura, fr.xml_raw, fr.indice_corpo,
           fr.fornitore_id sid, s.name nome,
           s.termini_giorni, s.termini_fine_mese, s.payment_method,
           count(*)::int n_rate,
           sum(r.importo) tot,
           (array_agg(r.id order by r.numero, r.id))[1] prima_rata
      from public.rate_fornitori r
      join public.fatture_ricevute fr on fr.id = r.fattura_ricevuta_id
      left join public.suppliers s on s.id = fr.fornitore_id
     where r.company_id = p_company_id
       and r.stato = 'da_pagare'
       and r.scadenza is null
       and fr.data_fattura is not null
       and (p_supplier is null or fr.fornitore_id = p_supplier)
     group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
  loop
    v_scad   := null;
    v_fonte  := null;
    v_gia    := false;
    v_perche := null;
    v_met    := null;

    -- (1) Quello che la fattura dichiara a parole: «Pagamento alla
    -- ricezione», «Rimessa Diretta», «FATTURA GIA' PAGATA». Viene prima
    -- dell'accordo perché è scritto su QUESTA fattura.
    if f.xml_raw is not null then
      v_piano := public.rate_pagamento_da_xml(f.xml_raw, f.indice_corpo);
      v_imm := (select e from jsonb_array_elements(v_piano) as t(e)
                 where e->>'origine' = 'immediato' and e->>'scadenza' is not null limit 1);
      if v_imm is not null then
        v_scad   := (v_imm->>'scadenza')::date;
        v_fonte  := 'immediato';
        v_gia    := coalesce((v_imm->>'gia_pagata')::boolean, false);
        v_perche := v_imm->>'nota';
        v_met    := public.metodo_da_codice_mp(v_imm->>'modalita');
      end if;
    end if;

    -- (2) Altrimenti l'accordo del fornitore, se una persona l'ha confermato.
    if v_scad is null and f.termini_giorni is not null then
      v_scad  := public.scadenza_accordo_fornitore(f.sid, f.data_fattura);
      v_fonte := 'accordo';
      v_perche := format('Scadenza dall''accordo del fornitore: %s giorni%s dalla data della fattura',
                         f.termini_giorni,
                         case when coalesce(f.termini_fine_mese, false) then ', a fine mese' else '' end);
      v_met := case when f.payment_method in
                      ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro')
                    then f.payment_method end;
    end if;

    if v_scad is null then
      continue;
    end if;

    if p_applica then
      -- La prima rata si AGGIORNA, non si rifà: così nessun collegamento già
      -- fatto (quote di banca, prima nota) si rompe. Prende tutto l'importo
      -- aperto senza data, e le eventuali altre si stornano: il totale dovuto
      -- resta quello di prima, al centesimo.
      update public.rate_fornitori as r
         set scadenza   = v_scad,
             importo    = f.tot,
             metodo     = coalesce(r.metodo, v_met),
             nota       = coalesce(nullif(r.nota, '') || ' · ', '') || v_perche,
             updated_at = now()
       where r.id = f.prima_rata;

      if f.n_rate > 1 then
        update public.rate_fornitori as r
           set stato      = 'stornata',
               nota       = coalesce(nullif(r.nota, '') || ' · ', '')
                            || 'Riunita nella prima rata, che ha ricevuto la scadenza',
               updated_at = now()
         where r.fattura_ricevuta_id = f.fid and r.company_id = p_company_id
           and r.stato = 'da_pagare' and r.scadenza is null and r.id <> f.prima_rata;
      end if;
    end if;

    fattura      := f.numero_fattura;
    fornitore    := f.nome;
    fornitore_id := f.sid;
    rate_prima   := f.n_rate;
    rate_dopo    := 1;
    importo      := f.tot;
    scadenza     := v_scad;
    fonte        := v_fonte;
    gia_pagata   := v_gia;
    perche       := v_perche;
    applicato    := p_applica;
    return next;
  end loop;
end
$$;

comment on function public.rate_fornitori_ridata_senza_data(uuid, uuid, boolean) is
  'Ridà la scadenza alle rate aperte senza data: prima da quello che la fattura dichiara a parole (pagamento contestuale), poi dall''accordo del fornitore. Con p_applica = false (predefinito) non scrive niente e dice solo cosa cambierebbe. Il totale dovuto non cambia mai: la prima rata viene aggiornata e prende l''importo aperto, le altre si stornano.';

revoke all on function public.rate_fornitori_ridata_senza_data(uuid, uuid, boolean) from public, anon;
grant execute on function public.rate_fornitori_ridata_senza_data(uuid, uuid, boolean) to authenticated, service_role;

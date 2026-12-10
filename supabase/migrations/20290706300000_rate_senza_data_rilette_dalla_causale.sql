-- ============================================================================
-- Le rate aperte senza data: rilette dalla causale (30/11/2026)
-- ----------------------------------------------------------------------------
-- `20290706200000` insegna a leggere le scadenze dalla Causale, ma solo per le
-- fatture che arrivano da adesso. Le rate già nate senza data restano dove
-- sono: questa funzione le ripassa, una fattura alla volta.
--
-- Due cose non cambiano MAI:
--  · il totale dovuto — la somma delle rate lette deve fare quella delle rate
--    aperte al centesimo, altrimenti la fattura si salta;
--  · l'identità della prima rata — viene aggiornata, non ricreata, così nessun
--    collegamento già fatto (quote di banca, prima nota) si rompe. Le eventuali
--    altre rate senza data della stessa fattura si stornano, le nuove si
--    aggiungono dopo l'ultimo numero.
-- Con `p_applica` false (predefinito) non scrive niente e dice solo cosa farebbe.
-- ============================================================================

create or replace function public.rate_fornitori_ridata_da_causale(
  p_company_id uuid,
  p_applica    boolean default false
) returns table(
  fattura        text,
  fornitore      text,
  rate_prima     integer,
  rate_dopo      integer,
  importo        numeric,
  scadenze       text,
  metodo_prima   text,
  metodo_dopo    text,
  applicato      boolean
)
language plpgsql
security definer
set search_path to ''
as $$
declare
  f         record;
  v_nuove   jsonb;
  v_somma   numeric;
  v_n       integer;
  v_max     integer;
  v_met     text;
  v_e       jsonb;
  i         integer;
begin
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.e_amministratore_di(p_company_id)) then
    raise exception 'Non autorizzato';
  end if;

  for f in
    select r.fattura_ricevuta_id fid,
           fr.numero_fattura, fr.cedente_ragione_sociale, fr.xml_raw, fr.indice_corpo,
           count(*)::int n_rate, sum(r.importo) tot, min(r.metodo) met,
           (array_agg(r.id order by r.numero, r.id))[1] prima_rata,
           max(r.numero) max_numero
      from public.rate_fornitori r
      join public.fatture_ricevute fr on fr.id = r.fattura_ricevuta_id
     where r.company_id = p_company_id
       and r.stato = 'da_pagare'
       and r.scadenza is null
     group by 1,2,3,4,5
  loop
    v_nuove := public.rate_pagamento_da_xml(f.xml_raw, f.indice_corpo);
    if not exists (select 1 from jsonb_array_elements(v_nuove) e where e->>'origine' = 'causale') then
      continue;
    end if;
    select sum((e->>'importo')::numeric) into v_somma from jsonb_array_elements(v_nuove) e;
    if v_somma is null or f.tot is null or abs(v_somma - f.tot) > 0.01 then
      continue;
    end if;
    v_n := jsonb_array_length(v_nuove);
    v_met := public.metodo_da_codice_mp(v_nuove->0->>'modalita');

    if p_applica then
      update public.rate_fornitori
         set scadenza = (v_nuove->0->>'scadenza')::date,
             importo  = (v_nuove->0->>'importo')::numeric,
             metodo   = coalesce(v_met, metodo),
             nota     = coalesce(nullif(nota, '') || ' · ', '') || 'Scadenza letta dalla causale della fattura',
             updated_at = now()
       where id = f.prima_rata;
      update public.rate_fornitori
         set stato = 'stornata',
             nota = coalesce(nullif(nota, '') || ' · ', '') || 'Sostituita dal piano letto dalla causale',
             updated_at = now()
       where fattura_ricevuta_id = f.fid and company_id = p_company_id
         and stato = 'da_pagare' and scadenza is null and id <> f.prima_rata;
      v_max := f.max_numero;
      for i in 2 .. v_n loop
        v_e := v_nuove->(i-1);
        v_max := v_max + 1;
        insert into public.rate_fornitori
          (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
           metodo, iban, stato, origine, nota)
        select r.company_id, r.company_cost_id, r.fattura_ricevuta_id, v_max,
               (v_e->>'scadenza')::date, (v_e->>'importo')::numeric,
               coalesce(v_met, r.metodo), nullif(v_e->>'iban',''), 'da_pagare', 'xml',
               'Rata letta dalla causale della fattura'
          from public.rate_fornitori r where r.id = f.prima_rata;
      end loop;
    end if;

    fattura      := f.numero_fattura;
    fornitore    := f.cedente_ragione_sociale;
    rate_prima   := f.n_rate;
    rate_dopo    := v_n;
    importo      := v_somma;
    scadenze     := (select string_agg(to_char((e->>'scadenza')::date,'DD/MM/YYYY') || ' ' ||
                             replace(to_char((e->>'importo')::numeric,'FM999999990.00'),'.',',') || ' EUR',
                             ' + ' order by (e->>'scadenza')::date)
                       from jsonb_array_elements(v_nuove) e);
    metodo_prima := f.met;
    metodo_dopo  := v_met;
    applicato    := p_applica;
    return next;
  end loop;
end
$$;

revoke all on function public.rate_fornitori_ridata_da_causale(uuid, boolean) from public, anon;
grant execute on function public.rate_fornitori_ridata_da_causale(uuid, boolean) to authenticated, service_role;

comment on function public.rate_fornitori_ridata_da_causale(uuid, boolean) is
  'Ridà la scadenza (e il numero di rate) alle rate aperte senza data, rileggendo la Causale della fattura. Con p_applica = false dice solo cosa farebbe. Salta ogni fattura dove la somma delle rate lette non coincide con quella delle rate aperte: il totale dovuto non cambia mai.';

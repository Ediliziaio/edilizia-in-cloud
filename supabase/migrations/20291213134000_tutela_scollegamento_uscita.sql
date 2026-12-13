-- Nessun aggiornamento dello storico. Per i vecchi collegamenti privi di riscontro
-- non è possibile distinguere una modifica successiva dai valori scritti al collegamento.
alter table private.uscite_collegamenti_fattura add column if not exists stato_dopo jsonb;

create or replace function private.uscita_stato_collegamento(c public.company_costs, f public.fatture_ricevute)
returns jsonb language sql stable security invoker set search_path to '' as $$
 select jsonb_build_array(c.senza_fattura, c.supplier_id, c.documento_riferimento,
   c.documento_data, c.order_id, c.notes, c.allocations, c.amount, c.vat_rate,
   c.annullato_il is not null, f.company_cost_id, f.stato, f.totale_documento)
$$;
revoke all on function private.uscita_stato_collegamento(public.company_costs,public.fatture_ricevute) from public, anon, authenticated;

create or replace function private.uscita_salva_stato_collegamento()
returns trigger language plpgsql security invoker set search_path to '' as $$
begin
  select private.uscita_stato_collegamento(c,f) into strict new.stato_dopo
  from public.company_costs c join public.fatture_ricevute f
    on f.company_id=c.company_id and f.company_cost_id=c.id
  where c.company_id=new.company_id and c.id=new.cost_id and f.id=new.fattura_id;
  return new;
end $$;
revoke all on function private.uscita_salva_stato_collegamento() from public, anon, authenticated;
create or replace trigger uscita_salva_stato_collegamento
before insert on private.uscite_collegamenti_fattura
for each row execute function private.uscita_salva_stato_collegamento();

CREATE OR REPLACE FUNCTION public.uscita_scollega_fattura(p_costo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
DECLARE f public.fatture_ricevute; u public.company_costs; l private.uscite_collegamenti_fattura; p jsonb; k public.company_costs;
BEGIN
  SELECT * INTO u FROM public.company_costs WHERE id = p_costo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata.' USING errcode = 'P0002'; END IF;
  PERFORM private.uscita_collega_autorizza(u.id, u.company_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u.company_id::text, 2810));

  SELECT * INTO l FROM private.uscite_collegamenti_fattura
   WHERE cost_id = u.id AND annullato_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('scollegata', false, 'gia_scollegata', true, 'costo', u.id);
  END IF;
  -- Il lock per azienda non protegge le modifiche dirette alle singole schede.
  SELECT * INTO STRICT u FROM public.company_costs
   WHERE id = p_costo AND company_id = l.company_id FOR UPDATE;
  SELECT * INTO STRICT f FROM public.fatture_ricevute
   WHERE id = l.fattura_id AND company_id = l.company_id FOR UPDATE;
  PERFORM private.uscita_collega_autorizza(u.id, u.company_id);
  IF l.stato_dopo IS NULL OR l.stato_dopo IS DISTINCT FROM private.uscita_stato_collegamento(u,f) THEN
    RAISE EXCEPTION 'Dati modificati o collegamento storico. Verifica uscita e fattura prima di scollegarle.'
      USING ERRCODE = 'P0001';
  END IF;
  IF l.costo_fattura_annullato IS NOT NULL THEN
    SELECT * INTO STRICT k FROM public.company_costs
      WHERE id = l.costo_fattura_annullato AND company_id = l.company_id FOR UPDATE;
    IF k.annullato_il IS NULL THEN
      RAISE EXCEPTION 'Costo già ripristinato. Verifica la fattura prima di scollegarla.';
    END IF;
  END IF;
  p := l.costo_prima;

  UPDATE public.company_costs
     SET senza_fattura = coalesce((p->>'senza_fattura')::boolean, true),
         supplier_id = (p->>'supplier_id')::uuid,
         documento_riferimento = p->>'documento_riferimento',
         documento_data = (p->>'documento_data')::date,
         order_id = (p->>'order_id')::uuid,
         notes = p->>'notes',
         updated_at = now()
   WHERE id = u.id;

  UPDATE public.fatture_ricevute
     SET company_cost_id = l.fattura_costo_prima,
         stato = coalesce(l.fattura_stato_prima, 'non_letta'),
         updated_at = now()
   WHERE id = l.fattura_id AND company_id = u.company_id;

  IF l.costo_fattura_annullato IS NOT NULL THEN
    SELECT * INTO k FROM public.company_costs WHERE id = l.costo_fattura_annullato;
    IF FOUND AND k.annullato_il IS NOT NULL THEN
      PERFORM public.costo_ripristina(k.id);
    END IF;
  END IF;

  UPDATE private.uscite_collegamenti_fattura SET annullato_at = now(), annullato_da = auth.uid() WHERE id = l.id;
  RETURN jsonb_build_object('scollegata', true, 'gia_scollegata', false, 'costo', u.id, 'fattura', l.fattura_id,
    'costo_ripristinato', l.costo_fattura_annullato);
END $function$;

-- Il costo di una riga affidata a una ditta è quello del SUO listino alla data del rendiconto.
-- Prima il salvataggio usava sempre il costo interno della voce generale: 8 h × 25 € = 200 €
-- anche con la ditta a 22 €, e il margine della commessa usciva sbagliato.
-- Senza un prezzo della ditta, o con un'unità diversa da quella della voce, il costo resta com'era.
-- Le righe già scritte non si toccano: si ricalcolano solo quando vengono riscritte.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.rendiconto_costo_listino_ditta()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_costo numeric;
begin
  if new.subappaltatore_id is null or new.listino_voce_id is null then
    return new;
  end if;

  select c.costo into v_costo
    from public.tariffa_costi_varianti c
    join public.tariffe_aziendali t
      on t.id = c.tariffa_id and t.company_id = c.company_id
   where c.company_id = new.company_id
     and c.tariffa_id = new.listino_voce_id
     and c.subappaltatore_id = new.subappaltatore_id
     and c.attivo
     and c.valid_from <= new.data
     and (c.valid_to is null or c.valid_to >= new.data)
     and private.unita_normale(new.unita_misura) = private.unita_normale(
           case when nullif(t.unita_fatturazione, '') is null
                     or (t.unita_fatturazione = 'pz' and nullif(t.unita, '') is not null and t.unita <> 'pz')
                then t.unita else t.unita_fatturazione end)
   order by c.is_default desc, c.sort_order, c.created_at, c.id
   limit 1;

  if v_costo is not null then
    new.costo_interno := round(new.quantita * v_costo, 2);
  end if;
  return new;
end;
$$;

revoke all on function private.rendiconto_costo_listino_ditta() from public, anon, authenticated;

-- «zz_»: deve scattare dopo gli altri trigger BEFORE, che possono riempire il costo,
-- compreso «zz_prezzo_accordo», che confronta il costo dei materiali con quello della voce.
create or replace trigger zz_rendiconto_costo_listino_ditta
  before insert or update of quantita, data, unita_misura, listino_voce_id, subappaltatore_id
  on public.appalto_rendiconto_righe
  for each row execute function private.rendiconto_costo_listino_ditta();

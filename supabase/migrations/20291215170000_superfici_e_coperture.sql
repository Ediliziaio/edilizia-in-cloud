set local lock_timeout='3s';
alter table public.generale_fonti
  add column assicurato boolean,
  add column scadenza_polizza date,
  add column garanzia text check (length(garanzia)<=500),
  add constraint polizza_coerente check (scadenza_polizza is null or assicurato is true);
alter table public.unita_immobiliari add column superfici jsonb;
grant select(superfici) on public.unita_immobiliari to authenticated;

-- Stessi controlli azienda, unità divisa e importi della funzione di salvataggio.
create function public.generale_unita_superfici(p_order_id uuid, p_dati jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  s jsonb := p_dati->'superfici';
  k text; v jsonb; mq numeric; peso numeric; totale numeric:=0; uid uuid;
begin
  if auth.uid() is null or jsonb_typeof(s) is distinct from 'object' then raise exception 'Dati mancanti'; end if;
  for k,v in select * from jsonb_each(s) loop
    if k not in ('interni','netti','terrazzo','giardino','balcone','cantina','garage')
      or jsonb_typeof(v->'mq') is distinct from 'number' or jsonb_typeof(v->'peso') is distinct from 'number'
    then raise exception 'Superficie non valida'; end if;
    mq:=(v->>'mq')::numeric; peso:=(v->>'peso')::numeric;
    if mq not between 0 and 999999 or peso not between 0 and 100 or mq<>round(mq,2) or peso<>round(peso,2)
      or (k='netti' and peso<>0) or (k='interni' and peso<>100)
    then raise exception 'Misura o coefficiente non valido'; end if;
    totale:=totale+mq*peso/100;
  end loop;
  if coalesce((s#>>'{netti,mq}')::numeric,0)>coalesce((s#>>'{interni,mq}')::numeric,0) or round(totale,2)<=0 then
    raise exception 'Controlla le superfici interne e commerciali';
  end if;
  uid:=public.generale_unita_salva(p_order_id,(p_dati-'superfici')||jsonb_build_object('mq_commerciali',round(totale,2)));
  update public.unita_immobiliari set superfici=s where order_id=p_order_id and id=uid;
  if not found then raise exception 'Unità non aggiornata'; end if;
  return uid;
end $$;
revoke all on function public.generale_unita_superfici(uuid,jsonb) from public,anon;
grant execute on function public.generale_unita_superfici(uuid,jsonb) to authenticated;

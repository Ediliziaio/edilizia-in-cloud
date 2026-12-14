-- Nessun ricalcolo dello storico. Aggiorna solo quantità riportate senza modifiche
-- dall'unico materiale riconoscibile in una bozza non valorizzata.
set local lock_timeout='3s';

create or replace function private.rendiconto_rettifica_materiale()
returns trigger language plpgsql security definer set search_path='' as $$
declare documento uuid;
begin
  if new.materiali_usati is not distinct from old.materiali_usati
     or new.annullato_at is not null or old.annullato_at is not null
     or new.stato not in ('inviato','approvato')
     or new.order_id is distinct from old.order_id or new.company_id is distinct from old.company_id
     or new.data_lavoro is distinct from old.data_lavoro then return null; end if;
  select g.id into documento from public.rendiconto_giornaliero_rapportini l
    join public.rendiconti_giornalieri g on g.id=l.rendiconto_giornaliero_id
    where l.rapportino_id=new.id and g.stato='bozza' and g.company_id=new.company_id
      and g.order_id=new.order_id and g.data=new.data_lavoro and g.accettato_il is null
      and not exists(select from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=g.id and r.sal_id is not null)
    for update of g;
  if not found then return null; end if;

  with fonti as (
    select versione, btrim(m->>'nome') nome, btrim(m->>'unita') um,
      case when m->>'quantita' ~ '^[0-9]{1,14}([.,][0-9]{1,4})?$'
           then replace(m->>'quantita',',','.')::numeric end q,
      m - 'quantita' - 'note' identita
    from (values (1,old.materiali_usati),(2,new.materiali_usati)) v(versione,righe)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(righe)='array' then righe else '[]'::jsonb end) m
    where jsonb_typeof(m)='object'
  ), delta as (
    select nome,um,max(q) filter(where versione=1) prima,max(q) filter(where versione=2) dopo
    from fonti group by nome,um
    having count(*)=2 and count(distinct versione)=2 and count(distinct identita)=1
  ), destinazioni as (
    select r.id,r.descrizione,r.unita_misura,
           count(*) over (partition by r.descrizione,r.unita_misura) n
    from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id=documento
      and r.da_rapportino_id=new.id and r.categoria='materiale'
  )
  update public.appalto_rendiconto_righe r set quantita=d.dopo,updated_at=now()
    from delta d join destinazioni t on t.descrizione=d.nome and t.unita_misura=d.um and t.n=1
    where r.id=t.id and r.company_id=new.company_id and r.order_id=new.order_id
      and r.quantita=d.prima and d.dopo>0 and d.dopo<>d.prima and r.stato='bozza'
      and r.prezzo_fonte='mancante' and not r.prezzo_a_mano and r.prezzo_unitario=0
      and r.costo_interno is null and r.tariffa_id is null and r.listino_voce_id is null
      and r.maggiorazione_pct=0 and r.sal_id is null and not r.extra_contratto;
  if found then
    update public.rendiconti_giornalieri set updated_at=now() where id=documento;
  end if;
  return null;
end $$;
revoke all on function private.rendiconto_rettifica_materiale() from public,anon,authenticated;
drop trigger if exists trg_rendiconto_rettifica_materiale on public.campo_rapportini;
create trigger trg_rendiconto_rettifica_materiale after update of materiali_usati
  on public.campo_rapportini for each row execute function private.rendiconto_rettifica_materiale();

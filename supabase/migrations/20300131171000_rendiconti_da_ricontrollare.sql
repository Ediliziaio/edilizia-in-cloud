-- «Da ricontrollare» anche per i rendiconti (28/12/2026). Un rendiconto confermato si corregge ancora finché il periodo non
-- è uscito, ma non restava scritto chi l'aveva corretto né se era cambiato qualcosa. Alla conferma si conserva l'impronta
-- di ciò che è stato visto; se poi un ALTRO la cambia si segna chi e quando. Tornato com'era, o ricontrollato, il segno sparisce.
-- Non tocca stato, righe, importi né SAL. I rendiconti confermati prima di oggi non hanno impronta: nessun segno all'indietro.
set local lock_timeout = '3s';

alter table public.rendiconti_giornalieri
  add column if not exists confermato_impronta text,
  add column if not exists corretto_da uuid,
  add column if not exists corretto_il timestamptz;
comment on column public.rendiconti_giornalieri.corretto_il is 'Corretto da un altro dopo la conferma e non ancora ricontrollato. Lo scrivono solo i trigger.';

-- Ciò che sposta soldi, ore o persone. Descrizione generale, note, ordine e legami restano fuori.
create or replace function private.rendiconto_impronta(p_id uuid) returns text
language sql stable security definer set search_path to '' as $f$
  select md5(g.data::text || g.order_id::text || coalesce((
    select string_agg(x.v, '|' order by x.v) from (
      select jsonb_build_array(r.categoria, btrim(r.descrizione), r.unita_misura, trim_scale(r.quantita), trim_scale(r.prezzo_unitario),
        trim_scale(coalesce(r.maggiorazione_pct, 0)), r.employee_id, r.subappaltatore_id, r.mezzo_id)::text v
      from public.appalto_rendiconto_righe r where r.rendiconto_giornaliero_id = g.id) x), ''))
  from public.rendiconti_giornalieri g where g.id = p_id;
$f$;
revoke all on function private.rendiconto_impronta(uuid) from public, anon, authenticated;

-- Alla conferma le righe sono già quelle definitive. Riaperto o annullato, il segno non ha più senso.
create or replace function private.rendiconto_segna_conferma() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  if new.stato is distinct from 'confermato' then
    new.confermato_impronta := null; new.corretto_da := null; new.corretto_il := null;
  elsif old.stato is distinct from 'confermato' or new.confermato_at is distinct from old.confermato_at then
    new.confermato_impronta := private.rendiconto_impronta(new.id); new.corretto_da := null; new.corretto_il := null;
  end if;
  return new;
end $f$;
revoke all on function private.rendiconto_segna_conferma() from public, anon, authenticated;
drop trigger if exists zz_rendiconto_segna_conferma on public.rendiconti_giornalieri;
create trigger zz_rendiconto_segna_conferma before update on public.rendiconti_giornalieri
  for each row execute function private.rendiconto_segna_conferma();

-- A fine transazione: il salvataggio aggiorna prima la testata e poi riscrive le righe.
create or replace function private.rendiconto_segna_correzione() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare g public.rendiconti_giornalieri%rowtype; v text; chi uuid := auth.uid();
begin
  select * into g from public.rendiconti_giornalieri where id = new.id;
  if not found or g.stato <> 'confermato' or g.confermato_impronta is null then return null; end if;
  v := private.rendiconto_impronta(g.id);
  if v = g.confermato_impronta then
    if g.corretto_il is not null then update public.rendiconti_giornalieri set corretto_da = null, corretto_il = null where id = g.id; end if;
  elsif chi is not null and chi = g.confermato_da then
    -- Lo corregge chi l'ha confermato: ha davanti la versione nuova, non deve ricontrollare se stesso.
    update public.rendiconti_giornalieri set confermato_impronta = v, corretto_da = null, corretto_il = null where id = g.id;
  else
    update public.rendiconti_giornalieri set corretto_da = chi, corretto_il = g.updated_at where id = g.id
      and (corretto_da is distinct from chi or corretto_il is distinct from g.updated_at);
  end if;
  return null;
end $f$;
revoke all on function private.rendiconto_segna_correzione() from public, anon, authenticated;
drop trigger if exists zz_rendiconto_segna_correzione on public.rendiconti_giornalieri;
create constraint trigger zz_rendiconto_segna_correzione after update of updated_at on public.rendiconti_giornalieri
  deferrable initially deferred for each row when (new.stato = 'confermato' and new.updated_at is distinct from old.updated_at)
  execute function private.rendiconto_segna_correzione();

-- Si scrive solo chi ha riguardato e quando. `p_corretto_il` è la versione vista: se intanto è cambiato di nuovo si rifiuta.
create or replace function public.rendiconto_giornaliero_ricontrolla(p_id uuid, p_corretto_il timestamptz) returns void
language plpgsql security definer set search_path to '' as $f$
declare g public.rendiconti_giornalieri%rowtype;
begin
  select * into g from public.rendiconti_giornalieri where id = p_id for update;
  if not found then raise exception 'Rendiconto inesistente' using errcode = '23514'; end if;
  perform private.rendiconto_giornaliero_puo_scrivere(g.order_id);
  if g.stato <> 'confermato' or g.corretto_il is null or g.corretto_il is distinct from p_corretto_il then
    raise exception 'Il rendiconto è cambiato di nuovo: riaprilo e ricontrollalo.' using errcode = 'PT409';
  end if;
  update public.rendiconti_giornalieri set confermato_da = auth.uid(), confermato_at = now(), updated_at = now() where id = p_id;
end $f$;
revoke all on function public.rendiconto_giornaliero_ricontrolla(uuid, timestamptz) from public, anon;
grant execute on function public.rendiconto_giornaliero_ricontrolla(uuid, timestamptz) to authenticated;

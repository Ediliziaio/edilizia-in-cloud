alter table public.bank_transactions
  add column if not exists chiuso_senza_documento_da uuid references auth.users(id) on delete set null,
  add column if not exists chiuso_senza_documento_il timestamptz;

comment on column public.bank_transactions.chiuso_senza_documento_da is
  'Chi ha chiuso il movimento senza documento (costo, giroconto, stipendi…). Lo scrive un trigger, e torna NULL quando il movimento si riapre.';
comment on column public.bank_transactions.chiuso_senza_documento_il is
  'Quando il movimento è stato chiuso senza documento.';

create or replace function private.bank_tx_chiuso_senza_documento_autore()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.chiuso_senza_documento is distinct from old.chiuso_senza_documento then
    if new.chiuso_senza_documento is null then
      new.chiuso_senza_documento_da := null;
      new.chiuso_senza_documento_il := null;
    else
      new.chiuso_senza_documento_da := auth.uid();
      new.chiuso_senza_documento_il := now();
    end if;
  end if;
  return new;
end
$$;

comment on function private.bank_tx_chiuso_senza_documento_autore() is
  'Registra chi e quando ha chiuso un movimento senza documento; azzera entrambi quando si riapre.';

drop trigger if exists bank_tx_chiuso_senza_documento_autore on public.bank_transactions;
create trigger bank_tx_chiuso_senza_documento_autore
  before update of chiuso_senza_documento on public.bank_transactions
  for each row
  execute function private.bank_tx_chiuso_senza_documento_autore();

create or replace function public.uscite_senza_documento_chiuse(
  p_company_id uuid,
  p_limite integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_esito jsonb;
begin
  perform private.bank_operativa_access(p_company_id, false);
  if public.puo_gestire_scadenze(p_company_id) is not true then
    raise exception 'Non hai il permesso di vedere i pagamenti ai fornitori' using errcode = '42501';
  end if;

  with chiuse as (
    select b.id movimento, b.booking_date data, round(abs(b.amount), 2) importo,
           b.description causale,
           coalesce(nullif(btrim(b.category), ''), b.chiuso_senza_documento) esito,
           b.chiuso_senza_documento_il quando,
           b.chiuso_senza_documento_da chi,
           'riapri'::text ritorno,
           null::uuid riconciliazione
      from public.bank_transactions b
     where b.company_id = p_company_id
       and b.amount < 0
       and b.chiuso_senza_documento is not null
    union all
    select b.id, b.booking_date, round(r.matched_amount, 2), b.description,
           coalesce(nullif(btrim(r.notes), ''), 'Collegato a un documento'),
           r.matched_at, r.matched_by, 'dettaglio', r.id
      from public.bank_reconciliations r
      join public.bank_transactions b on b.id = r.transaction_id and b.company_id = r.company_id
     where r.company_id = p_company_id
       and r.unmatched_at is null
       and b.amount < 0
  )
  select jsonb_build_object(
    'righe', coalesce(jsonb_agg(jsonb_build_object(
       'movimento', x.movimento,
       'data', x.data,
       'importo', x.importo,
       'causale', x.causale,
       'esito', x.esito,
       'quando', x.quando,
       'chi', x.chi,
       'chi_nome', x.chi_nome,
       'ritorno', x.ritorno,
       'riconciliazione', x.riconciliazione) order by x.quando desc nulls last, x.movimento), '[]'::jsonb)
  ) into v_esito
  from (
    select c.*,
           nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') chi_nome
      from chiuse c
      left join public.profiles p on p.id = c.chi
     order by c.quando desc nulls last, c.movimento
     limit v_limite
  ) x;

  return v_esito;
end
$function$;

comment on function public.uscite_senza_documento_chiuse(uuid, integer) is
  'Le ultime uscite di banca chiuse dalla coda: cosa, chi, quando, e da dove si torna indietro (riapri o dettaglio del movimento). 01/12/2026.';

revoke all on function public.uscite_senza_documento_chiuse(uuid, integer) from public, anon;
grant execute on function public.uscite_senza_documento_chiuse(uuid, integer) to authenticated, service_role;

-- 07/12/2026 — La lettera di trasmissione del SAL di contratto (commessa generale).
-- Finora la lettera che accompagna il SAL all'ente si scriveva fuori dal gestionale, con gli importi
-- ricopiati a mano: al SAL successivo si rifaceva da capo e i numeri potevano non coincidere col verbale.
-- Qui si salva una lettera per SAL: il testo (modificabile nell'editor dell'app) e i dati fissi
-- dell'appalto (destinatario, RUP, firmatario, contabilità fatte fuori dal gestionale). Gli importi NON
-- si salvano: la lettera li ricalcola dal SAL a ogni apertura, quindi coincidono sempre col verbale.
-- La lettera del SAL successivo parte dai dati fissi dell'ultima lettera della stessa generale.
-- Permessi: gli stessi del contratto (generale_contratti), perché la lettera è fatta di importi.
-- Idempotente.

set local lock_timeout = '3s';

create table if not exists public.generale_sal_lettere (
  sal_id uuid primary key references public.sal_records(id) on delete cascade,
  generale_id uuid not null references public.orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  contenuto jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create index if not exists generale_sal_lettere_generale_idx on public.generale_sal_lettere (generale_id, updated_at desc);
create index if not exists generale_sal_lettere_company_idx on public.generale_sal_lettere (company_id);

-- Il SAL deve essere della stessa generale e della stessa azienda: le regole controllano la generale,
-- questo controlla che sal_id non punti al SAL di un'altra commessa.
create or replace function private.generale_sal_lettera_coerente()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not exists (select 1 from public.sal_records s
                  where s.id = new.sal_id and s.order_id = new.generale_id and s.company_id = new.company_id) then
    raise exception using errcode = '23514', message = 'La lettera deve essere di un SAL di questa commessa.';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  return new;
end;
$function$;
revoke all on function private.generale_sal_lettera_coerente() from public, anon, authenticated;

drop trigger if exists generale_sal_lettera_coerente on public.generale_sal_lettere;
create trigger generale_sal_lettera_coerente
  before insert or update on public.generale_sal_lettere
  for each row execute function private.generale_sal_lettera_coerente();

alter table public.generale_sal_lettere enable row level security;

drop policy if exists blocco_utente_bloccato on public.generale_sal_lettere;
create policy blocco_utente_bloccato on public.generale_sal_lettere as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

drop policy if exists generale_sal_lettere_lettura on public.generale_sal_lettere;
create policy generale_sal_lettere_lettura on public.generale_sal_lettere for select to authenticated
  using (public.has_permission_for_company((select auth.uid()), 'can_view_orders', company_id)
         and public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', company_id));

drop policy if exists generale_sal_lettere_scrittura on public.generale_sal_lettere;
create policy generale_sal_lettere_scrittura on public.generale_sal_lettere for all to authenticated
  using (public.puo_modificare_commessa(generale_id)
         and public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', company_id))
  with check (company_id = public.get_order_company_id(generale_id)
              and public.puo_modificare_commessa(generale_id)
              and public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', company_id));

revoke all on table public.generale_sal_lettere from public, anon;
grant select, insert, update, delete on table public.generale_sal_lettere to authenticated;
grant all on table public.generale_sal_lettere to service_role;

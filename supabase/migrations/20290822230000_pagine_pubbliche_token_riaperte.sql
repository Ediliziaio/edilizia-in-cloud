-- Pagine pubbliche ferme dal 02/12/2026: firma del SAL e verifica del POS dal
-- QR. Gli slot del calendario di prenotazione erano a un passo dal fermarsi.
--
-- 20290801124900_commercial_privileged_rpc_boundary ha avvolto in blocco le
-- funzioni SECURITY DEFINER. Per il visitatore anonimo il wrapper passa da
-- private.commercial_rpc_assert_legacy, che chiede a commercial_rpc_restricted
-- se l'operazione è «riservata». Con un token, l'id non sta in nessuna delle
-- tabelle che guarda (seen = false) e allora basta che UNA azienda qualsiasi
-- abbia regole commerciali o un calendario pubblico: la risposta è sì, e
-- l'anonimo riceve 42501 «This privileged operation requires a resource-aware
-- adapter».
--
-- Effetto visto l'08/12/2026 con un anonimo vero, in transazione annullata:
--   sal_view_by_token, sal_sign_with_token, pos_verifica_pubblica → 42501 per
--   chiunque. Dei 3 link di firma SAL mai creati, nessuno è stato firmato.
--   slot_occupati_pubblici oggi risponde, perché nessuno dei 42 calendari
--   pubblici attivi appartiene a un'azienda con regole commerciali o
--   impostazioni di prenotazione; si fermerebbe (42501) appena una le mette.
--
-- Le quattro funzioni stanno in funzioni_pubbliche_di_proposito: la credenziale
-- è il token (o l'id del QR, o il calendario pubblico attivo), e il corpo
-- originale (private.commercial_raw_rpc_*) lo verifica già. I loro wrapper
-- «guard» tornano a chiamare il corpo originale senza il controllo commerciale.
-- Il ramo per gli utenti autenticati con restrizioni (commercial_rls_rpc_*) non
-- cambia: lo sceglie la funzione pubblica prima di arrivare qui.
--
-- Guardiano: v_funzioni_pubbliche_dietro_controllo_commerciale deve restare
-- vuota. Elenca ogni funzione pubblica di proposito il cui wrapper passa ancora
-- da commercial_rpc_assert_legacy.

set local lock_timeout = '3s';

-- I wrapper si chiamano col numero interno (oid) della funzione pubblica che
-- avvolgono: commercial_guard_rpc_<oid>, commercial_raw_rpc_<oid>. Quel numero
-- cambia da un database all'altro (in produzione sal_view_by_token è 557380, in
-- una ricostruzione da zero è un altro): per questo si cerca dal nome, come fa
-- 20290801124900, e non si scrive a mano. Se il wrapper non c'è, si salta.
do $migr$
declare
  v_oid oid;
begin
  -- sal_view_by_token
  v_oid := to_regprocedure('public.sal_view_by_token(uuid)');
  if v_oid is not null and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)', v_oid)) is not null then
    execute format($f$
      create or replace function public.commercial_guard_rpc_%1$s(p_token uuid)
      returns jsonb language plpgsql security definer set search_path = ''
      as $b$ begin return private.commercial_raw_rpc_%1$s(p_token); end $b$
    $f$, v_oid);
  else
    raise notice 'sal_view_by_token: nessun wrapper commerciale, salto';
  end if;

  -- sal_sign_with_token
  v_oid := to_regprocedure('public.sal_sign_with_token(uuid,text)');
  if v_oid is not null and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,text)', v_oid)) is not null then
    execute format($f$
      create or replace function public.commercial_guard_rpc_%1$s(p_token uuid, p_nome text)
      returns jsonb language plpgsql security definer set search_path = ''
      as $b$ begin return private.commercial_raw_rpc_%1$s(p_token, p_nome); end $b$
    $f$, v_oid);
  else
    raise notice 'sal_sign_with_token: nessun wrapper commerciale, salto';
  end if;

  -- pos_verifica_pubblica
  v_oid := to_regprocedure('public.pos_verifica_pubblica(uuid)');
  if v_oid is not null and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)', v_oid)) is not null then
    execute format($f$
      create or replace function public.commercial_guard_rpc_%1$s(p_emissione uuid)
      returns jsonb language plpgsql security definer set search_path = ''
      as $b$ begin return private.commercial_raw_rpc_%1$s(p_emissione); end $b$
    $f$, v_oid);
  else
    raise notice 'pos_verifica_pubblica: nessun wrapper commerciale, salto';
  end if;

  -- slot_occupati_pubblici
  v_oid := to_regprocedure('public.slot_occupati_pubblici(uuid,timestamptz,timestamptz)');
  if v_oid is not null and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,timestamptz,timestamptz)', v_oid)) is not null then
    execute format($f$
      create or replace function public.commercial_guard_rpc_%1$s(p_calendario uuid, p_da timestamptz, p_a timestamptz)
      returns table(inizio timestamptz, fine timestamptz) language plpgsql security definer set search_path = ''
      as $b$ begin
        return query select * from private.commercial_raw_rpc_%1$s(p_calendario, p_da, p_a);
      end $b$
    $f$, v_oid);
  else
    raise notice 'slot_occupati_pubblici: nessun wrapper commerciale, salto';
  end if;
end
$migr$;

-- Guardiano --------------------------------------------------------------------
create or replace view public.v_funzioni_pubbliche_dietro_controllo_commerciale
with (security_invoker = true) as
select f.nome as funzione,
       g.proname as wrapper
  from public.funzioni_pubbliche_di_proposito f
  join pg_catalog.pg_proc p on p.proname = f.nome
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
  join pg_catalog.pg_proc g
    on g.proname = substring(p.prosrc from 'commercial_guard_rpc_[0-9]+')
  join pg_catalog.pg_namespace gn on gn.oid = g.pronamespace and gn.nspname = 'public'
 where g.prosrc like '%commercial_rpc_assert_legacy%'
   -- aiutante delle regole della chat interna: all'anonimo deve dire «no», e
   -- il 42501 del controllo commerciale lo dice lo stesso (al posto di false)
   and f.nome <> 'internal_chat_is_order_channel';

revoke all on public.v_funzioni_pubbliche_dietro_controllo_commerciale from public, anon, authenticated;
grant select on public.v_funzioni_pubbliche_dietro_controllo_commerciale to service_role;

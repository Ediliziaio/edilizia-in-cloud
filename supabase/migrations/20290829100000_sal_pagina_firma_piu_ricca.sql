-- La pagina pubblica di firma del SAL (/firma-sal/<token>) mostra di più: stato del verbale,
-- scadenza del link, logo e colore dell'impresa, oggetto della commessa, periodo, importo netto da
-- liquidare con ritenuta e anticipazione, CIG e CUP. Prima rispondeva solo con voci e totale.
--
-- Chi ha il link è il committente del verbale: tutto quello che qui si aggiunge sta già nel
-- verbale e nel certificato che gli si manda. Non c'è nessun costo, nessun margine, nessun dato di
-- altre commesse.
--
-- La logica sta in una funzione nuova, private.sal_vista_pubblica(uuid). Il corpo che il wrapper
-- commerciale chiama (private.commercial_raw_rpc_<oid>) la richiama soltanto: il numero <oid> cambia
-- da un database all'altro, per questo si cerca dal nome (come 20290822230000) e non si scrive a
-- mano. Le chiavi che già c'erano restano tutte, con lo stesso significato: una pagina vecchia
-- (bundle in cache) continua a funzionare.
--
-- Idempotente: CREATE OR REPLACE, nessuna scrittura sui dati.

set local lock_timeout = '3s';

create or replace function private.sal_vista_pubblica(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_tok record;
  v_sal record;
  v_ord record;
  v_az record;
  v_ana record;
  v_gen record;
  v_cert record;
  v_rata text;
  v_voci jsonb;
  v_quadro jsonb := null;
  v_precedente numeric;
begin
  select * into v_tok from sal_signature_tokens where token = p_token;
  if v_tok is null then return jsonb_build_object('valid', false, 'reason', 'token_invalid'); end if;
  if v_tok.expires_at < now() and v_tok.signed_at is null then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;

  select * into v_sal from sal_records where id = v_tok.sal_id;
  select name, logo_url, brand_primary_color into v_az from companies where id = v_tok.company_id;
  select ragione_sociale, logo_url, colore_primario into v_ana from anagrafica_azienda where company_id = v_tok.company_id;
  select order_code, description, client_name, client_company into v_ord from orders where id = v_sal.order_id;
  select label into v_rata from order_installments where id = v_sal.installment_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'descrizione', descrizione,
           'importo_contrattuale', importo_contrattuale,
           'percentuale_avanzamento', percentuale_avanzamento,
           'importo_sal', importo_sal) order by created_at), '[]'::jsonb)
    into v_voci from sal_voci where sal_id = v_sal.id;

  -- Il quadro economico: SAL di contratto (generale_sal) o SAL di commessa (sal_certificati).
  select * into v_gen from generale_sal where sal_id = v_sal.id;
  if v_gen is not null then
    v_quadro := jsonb_build_object(
      'lordo', v_gen.lordo, 'precedente', v_gen.precedente,
      'ritenuta', v_gen.ritenuta, 'ritenuta_pct', v_gen.ritenuta_pct,
      'recupero', v_gen.recupero_anticipazione, 'altre_detrazioni', 0,
      'netto', v_gen.netto,
      'periodo_dal', v_gen.periodo_dal, 'periodo_al', v_gen.periodo_al,
      'cig', nullif(trim(v_gen.cig), ''), 'cup', nullif(trim(v_gen.cup), ''),
      'riferimento_contratto', nullif(trim(v_gen.riferimento_contratto), ''),
      'split_payment', v_gen.split_payment, 'reverse_charge', v_gen.reverse_charge);
  else
    select * into v_cert from sal_certificati where sal_id = v_sal.id;
    if v_cert is not null then
      v_quadro := jsonb_build_object(
        'lordo', coalesce(v_cert.lavori_contrattuali, 0) + coalesce(v_cert.varianti, 0),
        'ritenuta', v_cert.ritenuta, 'ritenuta_pct', v_cert.ritenuta_pct,
        'recupero', v_cert.recupero_anticipazione,
        'altre_detrazioni', v_cert.altre_detrazioni,
        'acconti_precedenti', v_cert.acconti_precedenti,
        'netto', v_cert.netto);
    end if;
  end if;

  return jsonb_build_object(
    -- le chiavi che c'erano già
    'valid', true,
    'gia_firmato', v_tok.signed_at is not null,
    'firmato_da', v_tok.signed_by_name,
    'firmato_il', v_tok.signed_at,
    'numero_sal', v_sal.numero_sal,
    'data_emissione', v_sal.data_emissione,
    'importo_totale', v_sal.importo_totale,
    'note', v_sal.note,
    'azienda', coalesce(nullif(trim(v_ana.ragione_sociale), ''), v_az.name),
    'commessa', v_ord.order_code,
    'rata', v_rata,
    'voci', v_voci,
    -- quelle nuove
    'stato', v_sal.stato,
    'scade_il', v_tok.expires_at,
    'azienda_logo', coalesce(nullif(trim(v_ana.logo_url), ''), nullif(trim(v_az.logo_url), '')),
    'azienda_colore', coalesce(nullif(trim(v_ana.colore_primario), ''), nullif(trim(v_az.brand_primary_color), '')),
    'commessa_nome', nullif(trim(v_ord.description), ''),
    'committente', coalesce(nullif(trim(v_ord.client_company), ''), nullif(trim(v_ord.client_name), '')),
    'quadro', v_quadro);
end
$fn$;

revoke all on function private.sal_vista_pubblica(uuid) from public, anon, authenticated;

-- Il corpo che il wrapper commerciale chiama: da qui in poi richiama la funzione nuova.
do $migr$
declare
  v_oid oid;
begin
  v_oid := to_regprocedure('public.sal_view_by_token(uuid)');
  if v_oid is not null and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)', v_oid)) is not null then
    execute format($f$
      create or replace function private.commercial_raw_rpc_%1$s(p_token uuid)
      returns jsonb language plpgsql security definer set search_path = public
      as $b$ begin return private.sal_vista_pubblica(p_token); end $b$
    $f$, v_oid);
  else
    raise notice 'sal_view_by_token: nessun corpo commerciale da aggiornare, salto';
  end if;
end
$migr$;

-- Synthetic wallet tables with the existing actual wallet function definitions.
-- No wallet data or balances are copied from production.
CREATE TABLE platform_settings(key text PRIMARY KEY,value text);
INSERT INTO platform_settings VALUES('credits_email_price_per_email','0.003');
CREATE TABLE company_credit_pool(company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,balance_eur numeric DEFAULT 0,total_recharged_eur numeric DEFAULT 0,total_spent_eur numeric DEFAULT 0,low_balance_blocked boolean DEFAULT false,updated_at timestamptz DEFAULT now());
CREATE TABLE company_credit_pool_ledger(id uuid DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id) ON DELETE CASCADE,service text,direction text,amount_eur numeric,balance_after numeric,description text,metadata jsonb,created_at timestamptz DEFAULT now());
CREATE TABLE email_credits(company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,balance_eur numeric,total_recharged_eur numeric DEFAULT 0,updated_at timestamptz DEFAULT now());
CREATE TABLE ai_credits(company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,balance_eur numeric,calls_blocked boolean DEFAULT false,blocked_reason text,updated_at timestamptz DEFAULT now());
CREATE TABLE whatsapp_credits(company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,balance_eur numeric,sends_blocked boolean DEFAULT false,updated_at timestamptz DEFAULT now());
CREATE TABLE email_credits_log(id uuid DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id) ON DELETE CASCADE,type text,amount_eur numeric,balance_before numeric,balance_after numeric,description text,campaign_id uuid,metadata jsonb);
CREATE FUNCTION assert_company_access(p_company_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN IF NOT private.commercial_system_writer() AND NOT private.commercial_member(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Company unavailable';END IF;END$$;
GRANT SELECT ON platform_settings,company_credit_pool,company_credit_pool_ledger,email_credits_log TO service_role;

CREATE OR REPLACE FUNCTION public.pool_consuma(p_company_id uuid, p_service text, p_cost numeric, p_description text DEFAULT NULL::text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_prima numeric; v_dopo numeric;
begin
  if p_cost is null or p_cost < 0 then
    raise exception 'importo non valido' using errcode = '22023';
  end if;

  select balance_eur into v_prima from public.company_credit_pool
   where company_id = p_company_id for update;

  if not found then
    insert into public.company_credit_pool (company_id, balance_eur) values (p_company_id, 0)
    on conflict (company_id) do nothing;
    v_prima := 0;
  end if;

  if coalesce(v_prima, 0) < p_cost then
    raise exception 'Crediti insufficienti: saldo % EUR, servono % EUR',
      to_char(coalesce(v_prima,0), 'FM999999990.0000'), to_char(p_cost, 'FM999999990.0000')
      using errcode = 'check_violation';
  end if;

  update public.company_credit_pool
     set balance_eur = round((balance_eur - p_cost)::numeric, 4),
         total_spent_eur = round((coalesce(total_spent_eur,0) + p_cost)::numeric, 4),
         updated_at = now()
   where company_id = p_company_id
  returning balance_eur into v_dopo;

  insert into public.company_credit_pool_ledger
    (company_id, service, direction, amount_eur, balance_after, description, metadata)
  values (p_company_id, p_service, 'out', p_cost, v_dopo, p_description, coalesce(p_metadata,'{}'::jsonb));

  perform public.pool_rispecchia(p_company_id, v_dopo);
  return jsonb_build_object('balance_before', v_prima, 'balance_after', v_dopo);
end; $function$
;

CREATE OR REPLACE FUNCTION public.pool_ricarica(p_company_id uuid, p_service text, p_amount numeric, p_description text DEFAULT NULL::text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_prima numeric; v_dopo numeric;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'importo non valido' using errcode = '22023';
  end if;

  select balance_eur into v_prima from public.company_credit_pool
   where company_id = p_company_id for update;
  if not found then v_prima := 0; end if;

  insert into public.company_credit_pool (company_id, balance_eur, total_recharged_eur)
  values (p_company_id, p_amount, p_amount)
  on conflict (company_id) do update set
    balance_eur = round((public.company_credit_pool.balance_eur + p_amount)::numeric, 4),
    total_recharged_eur = round((coalesce(public.company_credit_pool.total_recharged_eur,0) + p_amount)::numeric, 4),
    low_balance_blocked = false,
    updated_at = now()
  returning balance_eur into v_dopo;

  insert into public.company_credit_pool_ledger
    (company_id, service, direction, amount_eur, balance_after, description, metadata)
  values (p_company_id, coalesce(nullif(p_service,''),'topup'), 'in', p_amount, v_dopo,
          coalesce(p_description,'Ricarica portafoglio'), coalesce(p_metadata,'{}'::jsonb));

  perform public.pool_rispecchia(p_company_id, v_dopo);
  return jsonb_build_object('balance_before', coalesce(v_prima,0), 'balance_after', v_dopo);
end; $function$
;

CREATE OR REPLACE FUNCTION public.pool_rispecchia(p_company_id uuid, p_saldo numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.email_credits (company_id, balance_eur) values (p_company_id, p_saldo)
  on conflict (company_id) do update set balance_eur = p_saldo, updated_at = now();

  insert into public.ai_credits (company_id, balance_eur) values (p_company_id, p_saldo)
  on conflict (company_id) do update set
    balance_eur = p_saldo,
    calls_blocked = case when p_saldo > 0 and public.ai_credits.blocked_reason = 'balance_zero'
                         then false else public.ai_credits.calls_blocked end,
    updated_at = now();

  insert into public.whatsapp_credits (company_id, balance_eur) values (p_company_id, p_saldo)
  on conflict (company_id) do update set
    balance_eur = p_saldo,
    sends_blocked = case when p_saldo > 0 then false else public.whatsapp_credits.sends_blocked end,
    updated_at = now();
end; $function$
;

CREATE OR REPLACE FUNCTION public.add_email_credits_with_log(p_company_id uuid, p_amount numeric, p_type text DEFAULT 'topup'::text, p_description text DEFAULT NULL::text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_res jsonb;
begin
  v_res := public.pool_ricarica(p_company_id, 'email', p_amount,
             coalesce(p_description,'Ricarica crediti'), p_metadata);
  insert into public.email_credits_log
    (company_id, type, amount_eur, balance_before, balance_after, description, metadata)
  values (p_company_id, coalesce(p_type,'topup'), p_amount,
          (v_res->>'balance_before')::numeric, (v_res->>'balance_after')::numeric, p_description, p_metadata);
  return v_res;
end; $function$
;

CREATE OR REPLACE FUNCTION public.deduct_email_credits_with_log(p_company_id uuid, p_cost numeric, p_description text DEFAULT NULL::text, p_campaign_id uuid DEFAULT NULL::uuid, p_metadata jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_saldo numeric; v_res jsonb;
begin
  perform public.assert_company_access(p_company_id);

  select balance_eur into v_saldo from public.company_credit_pool where company_id = p_company_id;

  if p_company_id = '00000000-0000-0000-0000-000000000001'::uuid then
    return jsonb_build_object('balance_before', coalesce(v_saldo, 0), 'balance_after', coalesce(v_saldo, 0), 'esente', true);
  end if;

  if coalesce(v_saldo, 0) < p_cost then
    raise exception 'Crediti email insufficienti: saldo % EUR, servono % EUR',
      to_char(coalesce(v_saldo,0), 'FM999999990.0000'), to_char(p_cost, 'FM999999990.0000')
      using errcode = 'check_violation';
  end if;

  v_res := public.pool_consuma(p_company_id, 'email', p_cost, p_description,
             coalesce(p_metadata,'{}'::jsonb) || jsonb_build_object('campaign_id', p_campaign_id));

  insert into public.email_credits_log
    (company_id, type, amount_eur, balance_before, balance_after, description, campaign_id, metadata)
  values (p_company_id, 'deduct', p_cost,
          (v_res->>'balance_before')::numeric, (v_res->>'balance_after')::numeric,
          p_description, p_campaign_id, p_metadata);

  return v_res;
end; $function$
;
REVOKE ALL ON FUNCTION public.pool_consuma(uuid,text,numeric,text,jsonb),public.pool_ricarica(uuid,text,numeric,text,jsonb),public.pool_rispecchia(uuid,numeric),public.deduct_email_credits_with_log(uuid,numeric,text,uuid,jsonb),public.add_email_credits_with_log(uuid,numeric,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_email_credits_with_log(uuid,numeric,text,uuid,jsonb),public.add_email_credits_with_log(uuid,numeric,text,text,jsonb) TO service_role;

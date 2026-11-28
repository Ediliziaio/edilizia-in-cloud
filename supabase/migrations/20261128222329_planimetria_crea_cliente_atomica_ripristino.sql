-- Ripristino della RPC di creazione con cliente diretto.
-- Verifica in sola lettura del 28/11/2026: customer_id e la registrazione
-- 20290201100000 esistono nel database ufficiale, ma questa funzione manca.
-- Non modifica dati o policy: riporta la sola API già prevista dal contratto.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function public.planimetria_crea_cliente(
  p_company_id uuid, p_titolo text, p_documento jsonb, p_customer_id uuid,
  p_quantita jsonb default null, p_origine text default 'manuale', p_nota text default null,
  p_order_id uuid default null, p_quote_id uuid default null,
  p_computo_upload_id uuid default null, p_survey_id uuid default null, p_contact_id uuid default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  v_id := public.planimetria_crea(p_company_id, p_titolo, p_documento, p_quantita, p_origine, p_nota,
    p_order_id, p_quote_id, p_computo_upload_id, p_survey_id, p_contact_id);
  update public.planimetrie set customer_id = p_customer_id where id = v_id;
  return v_id;
end $$;

revoke all on function public.planimetria_crea_cliente(uuid,text,jsonb,uuid,jsonb,text,text,uuid,uuid,uuid,uuid,uuid) from public, anon;
grant execute on function public.planimetria_crea_cliente(uuid,text,jsonb,uuid,jsonb,text,text,uuid,uuid,uuid,uuid,uuid) to authenticated, service_role;

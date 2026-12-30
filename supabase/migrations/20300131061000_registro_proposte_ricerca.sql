-- ILIKE richiede testo. La vista usa i privilegi e le policy della tabella per chi legge.
create or replace view public.action_proposals_audit_search
with (security_invoker = true) as
select id, company_id, proposal_id::text as proposal_id, event_type, event_data,
       user_id, ip_address, created_at
from public.action_proposals_audit_log;

revoke all on public.action_proposals_audit_search from public, anon, authenticated;
grant select on public.action_proposals_audit_search to authenticated;

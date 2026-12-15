-- Stop new signups. Preserve tenant access, paid conversions, receipts and audit.
begin;
revoke execute on function public.start_free_workspace(text,text,text) from authenticated, anon, public;
update public.subscription_plans set is_active=false
 where id='b757a5a2-f1e7-4e16-86a6-915c0636ba99' and slug='free';
commit;

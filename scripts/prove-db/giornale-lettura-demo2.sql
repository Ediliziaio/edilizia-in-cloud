-- Eseguire come postgres. Nessuna modifica persistente ai profili della demo.
begin;
set local statement_timeout = '15s';
do $test$
declare
  azienda constant uuid := 'd2000000-0000-4000-a000-000000000002';
  persona record;
  pagine int;
  controlli int := 0;
  controlli_admin int := 0;
begin
  select count(*) into pagine from public.giornale_lavori where company_id = azienda and not visibile_cliente;
  if pagine = 0 then raise exception 'Mancano pagine interne nella demo'; end if;
  for persona in
    select p.id, r.role::text as ruolo from public.profiles p join public.user_roles r on r.user_id=p.id
    where p.company_id = azienda and r.role::text in ('company_admin','subcontractor','call_center','employee','company_staff')
  loop
    perform set_config('request.jwt.claims', json_build_object('sub',persona.id,'role','authenticated')::text, true);
    set local role authenticated;
    if persona.ruolo = 'company_admin' and not public.utente_bloccato() then
      if not exists (select 1 from public.giornale_lavori where company_id = azienda and not visibile_cliente)
        then raise exception 'Admin senza pagine interne'; end if;
      controlli_admin := controlli_admin + 1;
    elsif not public.has_permission_for_company(auth.uid(),'can_view_giornale_lavori',azienda)
      and not public.puo_modificare_giornale(azienda)
      and coalesce(public.authorization_work_reports_read_context()->'companies'->(azienda::text)->'policy'->'can_view_giornale_lavori.1'->>'decision','inherit') <> 'allow'
      and not public.user_can_read_accountant_company(azienda) then
      if exists (select 1 from public.giornale_lavori where company_id = azienda and not visibile_cliente)
        or exists (select 1 from public.giornale_annotazioni where company_id = azienda)
        or exists (select 1 from public.giornale_eventi where company_id = azienda)
        or exists (select 1 from public.giornale_foto where company_id = azienda)
        or exists (select 1 from storage.objects where bucket_id='foto-cantiere'
                   and split_part(name,'/',1)=azienda::text and split_part(name,'/',3)='giornale')
        then raise exception 'Accesso interno imprevisto per %',persona.ruolo; end if;
      controlli := controlli + 1;
    end if;
    reset role;
  end loop;
  if controlli = 0 or controlli_admin = 0 then raise exception 'Profili di prova mancanti'; end if;
  raise notice 'Test completati, % esclusi e % amministratori', controlli, controlli_admin;
end $test$;
rollback;

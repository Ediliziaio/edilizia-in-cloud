-- Il cron nativo gira con session_user postgres e role none, senza utente Auth.
-- Non basta un claim service_role: l'identità di sessione non è impostabile da JWT.
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean)')
   AND md5(prosrc) IN ('94e1a342f211638863851e1b3ed2a4c5','0c6c2db1edaa2505033d6d7aeb980b7a')) THEN
  RAISE EXCEPTION 'Guardia contabile diversa dalla versione verificata: interrompere e riallineare';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION private.fattura_collisioni_prepara_contabilita(p_company uuid, p_anno integer, p_anteprima boolean, p_generazione boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare dal date; al date;
begin
 if p_company is null or not (
    coalesce(auth.role(),'')='service_role' and (coalesce(current_setting('role',true),'')='service_role' or (session_user='postgres' and coalesce(current_setting('role',true),'')='none' and auth.uid() is null))
    or auth.uid() is not null and case when p_anteprima then public.contabilita_puo_leggere(p_company) is true
     else public.contabilita_puo_scrivere(p_company) is true end
 ) then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_anno is null or p_anno not between 2000 and 2100 then
  raise exception 'Esercizio non valido' using errcode='22023';
 end if;
 if not p_anteprima then
  -- Dopo l'attesa occorre lo snapshot aggiornato di READ COMMITTED.
  if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Per generare le scritture avvia una nuova transazione' using errcode='25001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fattura-contabilita:'||p_company,0));
  if auth.uid() is not null and public.contabilita_puo_scrivere(p_company) is not true
     and not (coalesce(auth.role(),'')='service_role' and (coalesce(current_setting('role',true),'')='service_role' or (session_user='postgres' and coalesce(current_setting('role',true),'')='none' and auth.uid() is null))) then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
 end if;
 if p_generazione then
  dal:=make_date(p_anno,1,1);al:=make_date(p_anno,12,31);
  perform private.fattura_collisioni_verifica_periodo(p_company,dal,al);
  if exists(select from private.fattura_collisioni_segnalazioni s where s.company_id=p_company
   and s.archivio_a<>s.archivio_b and s.id_a=s.id_b
   and (exists(select from public.invoices i where (i.company_id,i.id)=(p_company,s.id_a) and i.issue_date between dal and al)
    or exists(select from public.documenti_fiscali d where (d.company_id,d.id)=(p_company,s.id_a) and d.data_emissione between dal and al))) then
   raise exception 'Identità della fattura da riconciliare prima di generare le scritture' using errcode='P0001';
  end if;
 else
  perform private.fattura_collisioni_verifica_finanza(p_company);
 end if;
end$function$

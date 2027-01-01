-- Un SAL si approva solo se il contratto con la ditta è uscito dalla bozza o è firmato (02/01/2027).
-- Approvare un SAL riconosce un debito: prima si poteva fare anche con il contratto ancora in bozza.
--
-- Vale solo quando il SAL DIVENTA «verificato», da un utente, d'ora in poi:
--  * i SAL già approvati o pagati restano come sono, e si possono ancora pagare;
--  * togliere un pagamento (pagato → verificato) non è una nuova approvazione;
--  * il SAL creato dalle misure nasce già «verificato»: vale la stessa regola, e l'app lo dice prima;
--  * registrare un SAL «da verificare» e contestarlo resta possibile anche in bozza.
-- La firma, digitale o su carta, scrive `firmato_il` e non cambia lo stato: per questo si guardano tutti e due.
-- Ripristino: drop trigger sal_sub_contratto_pronto on public.sal_subappaltatori; drop function public.sal_sub_contratto_pronto();

create or replace function public.sal_sub_contratto_pronto()
returns trigger
language plpgsql
security definer
set search_path to ''
as $f$
begin
  -- Importazioni e manutenzione (nessun utente) non passano da qui.
  if auth.uid() is null or new.stato is distinct from 'verificato' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.stato in ('verificato', 'pagato') then return new; end if;
  end if;
  if exists (select 1 from public.contratti_subappalto c
              where c.id = new.contratto_id and c.company_id = new.company_id
                and c.stato = 'bozza' and c.firmato_il is null and not c.senza_documento) then
    raise exception using errcode = '23514',
      message = 'Il contratto con la ditta è ancora in bozza: fallo firmare, poi approva il SAL.';
  end if;
  return new;
end
$f$;
revoke all on function public.sal_sub_contratto_pronto() from public, anon, authenticated;

create or replace trigger sal_sub_contratto_pronto
  before insert or update of stato on public.sal_subappaltatori
  for each row execute function public.sal_sub_contratto_pronto();

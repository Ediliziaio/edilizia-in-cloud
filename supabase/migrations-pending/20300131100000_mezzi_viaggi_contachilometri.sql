-- NON APPLICATA: serve il sì di Florin. Poi va spostata in supabase/migrations/,
-- applicata con apply_migration e riallineata la versione (vedi CLAUDE.md).
--
-- Difetto 55 delle prove delle guide: un viaggio con il contachilometri scritto non
-- aggiornava il mezzo, e l'avviso del tagliando arrivava tardi o mai. Vale solo per
-- i viaggi verificati dall'ufficio, e il contatore non torna mai indietro (come per
-- i tagliandi, mezzi_aggiorna_contatore). Nessuna riga esistente viene riscritta.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.mezzi_viaggi_aggiorna_contatore()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.stato = 'verificato' and new.contatore_fine is not null then
    update public.mezzi
       set contatore = new.contatore_fine,
           contatore_aggiornato_il = (new.arrivo at time zone 'Europe/Rome')::date
     where id = new.mezzo_id
       and company_id = new.company_id
       and contatore_unita = 'km'
       and (contatore is null or contatore < new.contatore_fine);
  end if;
  return new;
end;
$$;
revoke all on function public.mezzi_viaggi_aggiorna_contatore() from public, anon, authenticated;

drop trigger if exists trg_mezzi_viaggi_contatore on public.mezzi_viaggi;
create trigger trg_mezzi_viaggi_contatore after insert or update of stato, contatore_fine on public.mezzi_viaggi
  for each row execute function public.mezzi_viaggi_aggiorna_contatore();

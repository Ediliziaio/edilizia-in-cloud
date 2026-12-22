-- NON APPLICATA. Da applicare solo con l'ok di Florin (vedi CLAUDE.md, «Come applicare una migrazione»).
-- Oggi il controllo «nessuno ha salvato nel frattempo» lo fa solo la pagina. Qui lo pretende anche il
-- database: chi riscrive i costi deve partire dall'ultima versione, qualunque programma usi.
-- Le due strade esistenti (pagina e preventivo_salva_progressione_costi) aumentano già la versione di uno.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.analisi_costi_versione_progressiva()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.dati is distinct from old.dati or new.versione is distinct from old.versione)
    and new.versione <> old.versione + 1 then
    raise exception 'Analisi costi cambiata nel frattempo' using errcode = '40001';
  end if;
  return new;
end;
$$;
revoke all on function public.analisi_costi_versione_progressiva() from public, anon, authenticated;

drop trigger if exists analisi_costi_versione_progressiva on public.preventivo_analisi_costi;
create trigger analisi_costi_versione_progressiva before update on public.preventivo_analisi_costi
  for each row execute function public.analisi_costi_versione_progressiva();

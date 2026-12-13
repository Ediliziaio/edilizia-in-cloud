-- La RPC aggiorna la testata nella stessa transazione delle righe.
-- Un solo segnale per modifica della testata, senza trasmettere prezzi o persone.
set local lock_timeout = '3s';
drop trigger if exists commessa_campo_sync_rendiconto on public.rendiconti_giornalieri;
create trigger commessa_campo_sync_rendiconto
after insert or update or delete on public.rendiconti_giornalieri
for each row execute function public.commessa_campo_segnala_modifica();

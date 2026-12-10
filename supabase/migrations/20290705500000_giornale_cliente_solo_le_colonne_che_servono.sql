-- Il committente leggeva le pagine firmate del giornale dalla tabella, e la regola gli dava la
-- riga intera: nota interna, posizione GPS, immagine della firma, persone presenti. Nel portale
-- servono quattro colonne. Qui nasce la vista che porta solo quelle, con le condizioni dentro
-- (pagina firmata, segnata visibile, commessa sua, utente non bloccato), così il portale non
-- ripete i filtri e non può leggere il resto.
-- `security_barrier` perché le condizioni non vanno valutate dopo un filtro dell'utente.
create or replace view public.giornale_cliente with (security_barrier = true) as
select g.id,
       g.order_id,
       g.data_lavori,
       g.lavorazioni_eseguite,
       g.avanzamento_percentuale
  from public.giornale_lavori g
  join public.orders_visibili o on o.id = g.order_id
 where coalesce(g.visibile_cliente, false) is true
   and g.stato = 'firmata'
   and o.customer_id = (select auth.uid())
   and not coalesce(public.utente_bloccato(), true);

revoke all on public.giornale_cliente from public;
grant select on public.giornale_cliente to authenticated;

comment on view public.giornale_cliente is
  'Le pagine di giornale che il committente può leggere, con le sole colonne del portale. Le foto hanno una regola loro su giornale_foto e si chiedono a parte.';

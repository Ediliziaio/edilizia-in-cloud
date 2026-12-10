-- Una ritenuta attiva può venire da un rendiconto cumulativo, che non ha una commessa sola
-- ───────────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026, provando a registrare la ritenuta del rendiconto al committente. Il registro
-- pretendeva che ogni ritenuta attiva avesse una commessa (`order_id`), ma il rendiconto al
-- committente può essere mensile e cumulativo — un documento solo per tutte le commesse di quel
-- committente, come dice il suo contratto — e in quel caso di commesse ne ha tante, quindi nessuna.
-- Succede proprio a chi lavora a chiamata, cioè a chi ha più bisogno che la trattenuta sia ricordata.
--
-- Ora una ritenuta attiva vale anche se, al posto della commessa, porta il rendiconto da cui viene
-- (`appalto_sal_id`): da lì si risale al committente e al periodo. Il resto del vincolo non cambia.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

alter table public.ritenute_garanzia drop constraint if exists ritenute_garanzia_riferimento_check;

alter table public.ritenute_garanzia add constraint ritenute_garanzia_riferimento_check check (
  (direzione = 'passiva' and (contratto_id is not null or order_id is not null))
  or (direzione = 'attiva' and (order_id is not null or appalto_sal_id is not null))
);

comment on constraint ritenute_garanzia_riferimento_check on public.ritenute_garanzia is
  'Una ritenuta passiva ha il contratto o la commessa; una attiva ha la commessa oppure il rendiconto al committente da cui viene (29/11/2026).';

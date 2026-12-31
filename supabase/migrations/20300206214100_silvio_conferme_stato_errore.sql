-- S-13 (audit di Silvio, 31/12/2026).
--
-- Una conferma approvata la cui azione fallisce restava «approvata», come se fosse riuscita.
-- Serve uno stato suo. Va applicata PRIMA di pubblicare silvio-orchestratore; se l'ordine si
-- inverte la funzione regge comunque (lascia «approvata» con l'errore nelle note, come oggi).
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.silvio_coda_conferme DROP CONSTRAINT IF EXISTS silvio_coda_conferme_stato_check;
ALTER TABLE public.silvio_coda_conferme ADD CONSTRAINT silvio_coda_conferme_stato_check
  CHECK (stato IN ('in_attesa', 'approvata', 'rifiutata', 'modificata', 'scaduta', 'errore'));

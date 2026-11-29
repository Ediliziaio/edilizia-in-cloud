-- Contratto col committente: oggetto, luogo e chi firma (29/11/2026)
--
-- La pagina del contratto (`ContrattoCommittentePagina`) chiedeva questi tre campi da quando è
-- nata (09/11/2026), ma le colonne in produzione non c'erano: la pagina li nasconde con una
-- sonda (`select oggetto_lavori limit 1`) e il passo «1. Lavori» restava quasi vuoto — loro
-- riferimento, valido dal, valido al. Nel PDF del contratto i tre campi hanno già il loro posto
-- (`datiDaAccordo`: la testata «Oggetto / Luogo dei lavori / Riferimento del committente» e il
-- rappresentante del committente sotto la firma): senza colonne, quelle righe uscivano vuote.
--
-- Tre colonne di testo, nullabili: nessun contratto esistente cambia, e la sonda della pagina
-- comincia a rispondere sì da sé.
alter table public.appalto_contratti
  add column if not exists oggetto_lavori text,
  add column if not exists luogo_lavori text,
  add column if not exists firmatario_committente text;

comment on column public.appalto_contratti.oggetto_lavori is
  'Che lavori copre il contratto. Finisce nella testata del PDF.';
comment on column public.appalto_contratti.luogo_lavori is
  'Dove si lavora: un indirizzo, oppure «vari, come da singoli ordini».';
comment on column public.appalto_contratti.firmatario_committente is
  'Chi firma per il committente. Nel PDF esce sotto la firma, come rappresentante.';

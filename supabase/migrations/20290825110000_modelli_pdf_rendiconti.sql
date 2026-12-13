-- I rendiconti entrano nei Modelli PDF (08/12/2026, lotto 2 di
-- docs/piano-personalizzazione-rapportini-rendiconti-20261208.md, lacune M3 e M7).
--
-- Tre tipi nuovi di `company_document_templates`:
--   rendiconto_giorno   — il rendiconto giornaliero al committente;
--   rendiconto_periodo  — i giorni confermati in un documento solo (porta anche il
--                         raggruppamento scelto: per giorno, per persona, per voce);
--   rendiconto_appalto  — il rendiconto d'appalto / SAL, che fino a oggi aveva stile fisso.
--
-- Fino a ieri il rendiconto giornaliero e quello di periodo riusavano il modello «Lavori in
-- economia»: chi voleva personalizzare il proprio rendiconto doveva indovinare quel nome. Per
-- questo la configurazione di `economia`, dove esiste, viene COPIATA nei due tipi nuovi: un'azienda
-- che aveva già personalizzato «Lavori in economia» continua a vedere il rendiconto come lo vedeva
-- ieri, e da ora in poi lo modifica sotto il suo nome. Il rendiconto d'appalto NON riceve la copia:
-- non ha mai avuto l'aspetto dell'economia, e il suo standard riproduce l'uscita di oggi.
--
-- Il giorno di soli viaggi resta sul modello «Rapporti trasporti», come dal 28/11/2026.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.company_document_templates
  drop constraint if exists company_document_templates_document_type_check;
alter table public.company_document_templates
  add constraint company_document_templates_document_type_check
  check (document_type in (
    'materiali','richiesta','servizi','trasporti','economia','rapportino','fine_lavori',
    'rendiconto_giorno','rendiconto_periodo','rendiconto_appalto'
  ));

-- La copia: solo dove l'azienda ha davvero un modello `economia` e non ha ancora quello nuovo.
-- Il `nome` resta quello del tipo nuovo, altrimenti nell'editor si leggerebbe «Lavori in economia».
insert into public.company_document_templates (company_id, document_type, config, updated_at)
select e.company_id, t.tipo,
       e.config - 'nome' || jsonb_build_object('nome', t.nome),
       now()
  from public.company_document_templates e
  cross join (values
    ('rendiconto_giorno', 'Rendiconto giornaliero'),
    ('rendiconto_periodo', 'Rendiconto di periodo')
  ) as t(tipo, nome)
 where e.document_type = 'economia'
on conflict (company_id, document_type) do nothing;

comment on table public.company_document_templates is
  'Personalizzazioni dei modelli PDF operativi per azienda, rendiconti compresi (rendiconto_giorno, rendiconto_periodo, rendiconto_appalto dall''08/12/2026). Nessuna modifica retroattiva ai PDF già emessi.';

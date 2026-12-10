-- OCR documenti: scelta esplicita Haiku 5.5, senza fallback silenzioso ad altri modelli.
-- Non modifica limiti, prezzi stimati, abilitazione, parametri, permessi o budget.
-- pdf_vision_extract e computo_extract sono condivisi con altre AI: rimangono
-- invariati; i soli chiamanti OCR usano _shared/modelloOcr.ts.
-- Non inserisce modelli nel catalogo né inventa prezzi/provider mancanti.
-- Aggiornamento idempotente: la seconda esecuzione non riscrive le righe.
update public.ai_router_config
   set primary_model = 'anthropic/claude-haiku-5.5',
       fallback_models = '[]'::jsonb
 where task_key in (
   'ddt_ocr',
   'fattura_ricevuta_ocr',
   'bank_statement_ocr',
   'listino_extract',
   'biz_card_ocr',
   'tabella_finanziamento_extract',
   'rapportini_da_documento',
   'campo_scontrino',
   'generale_documenti_ocr'
 )
   and (primary_model is distinct from 'anthropic/claude-haiku-5.5'
        or fallback_models is distinct from '[]'::jsonb);

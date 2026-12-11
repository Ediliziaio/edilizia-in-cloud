insert into public.ai_router_config
  (task_key, task_label, primary_model, fallback_models, default_params, category, estimated_cost_per_million, tier_key, enabled)
values
  ('pdf_tipo_rapportino', 'Classifica rapportino su PDF scansionato', 'google/gemini-2.5-flash',
   '["anthropic/claude-haiku-4.5", "openai/gpt-4o-mini"]'::jsonb,
   '{"max_tokens": 300, "temperature": 0.1}'::jsonb, 'extraction', 0.4000, 't2_vision', true),
  ('rapportino_ocr_pdf', 'Trascrizione rapportino da PDF scansionato', 'google/gemini-2.5-flash',
   '["anthropic/claude-haiku-4.5", "openai/gpt-4o-mini"]'::jsonb,
   '{"max_tokens": 6000, "temperature": 0.05}'::jsonb, 'extraction', 0.4000, 't2_vision', true)
on conflict (task_key) do nothing;

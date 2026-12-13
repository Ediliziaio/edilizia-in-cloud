-- Le etichette dei campi propri tradotte nelle lingue del cantiere (lotto 3 del piano 08/12/2026).
--
-- Il compito nuovo `modulo_traduci_etichette` ha il ricarico minimo: è una chiamata corta, qualche decina di
-- frasi brevi, e serve solo a far leggere il rapportino all'operaio. Senza questa riga prenderebbe `default`,
-- che è lo stesso 3×: la riga c'è perché il compito compaia col suo nome in «Consumo AI» e si possa cambiare
-- da solo (`ai_ricarico_anteprima` prima di toccarla).
insert into public.ai_ricarico_compito (compito, moltiplicatore, note)
values ('modulo_traduci_etichette', 3.00, 'traduzione delle etichette del modulo di cantiere: frasi corte, ricarico minimo')
on conflict (compito) do nothing;

-- La catena dei modelli: tradurre etichette corte non chiede un modello grande, e il ripiego non deve costare
-- di più del primo. Senza questa riga il router userebbe la configurazione di scorta (gpt-4o-mini, t2_vision).
insert into public.ai_router_config (task_key, task_label, task_description, primary_model, fallback_models, default_params, category, tier_key)
values ('modulo_traduci_etichette', 'Traduzione etichette del modulo di cantiere',
        'Etichette, aiuti, opzioni e voci dei campi propri dell''azienda nelle lingue dell''app operai. Proposta: l''azienda la corregge a mano.',
        'anthropic/claude-haiku-4.5', '["openai/gpt-4o-mini"]'::jsonb,
        '{"temperature": 0, "max_tokens": 4000}'::jsonb, 'generation', 't1_economic')
on conflict (task_key) do nothing;

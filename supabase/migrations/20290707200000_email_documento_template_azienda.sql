-- Il messaggio standard con cui la fattura parte al cliente (30/11/2026).
--
-- Il titolare: «crea un bel messaggio standard da mandare, con un oggetto e un messaggio
-- personalizzato, e fai che lo possa modificare nelle impostazioni della fatturazione».
-- Finora oggetto e testo erano scritti nel codice: chi spediva se li riscriveva ogni volta.
--
-- Due campi sull'anagrafica fiscale, accanto agli altri testi di serie
-- (testo_intro_default, note_fattura_default). Dentro si possono usare i segnaposto
-- {cliente} {documento} {numero} {data} {scadenza} {totale} {azienda}: li sostituisce
-- chi manda l'email (_shared/emailDocumentoTesto.ts), così l'azienda scrive una volta
-- e vale per tutte le fatture.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.anagrafica_azienda
  add column if not exists email_oggetto_default   text,
  add column if not exists email_messaggio_default text;

comment on column public.anagrafica_azienda.email_oggetto_default is
  'Oggetto di serie dell''email con cui si manda un documento al cliente. Segnaposto: {cliente} {documento} {numero} {data} {scadenza} {totale} {azienda}.';
comment on column public.anagrafica_azienda.email_messaggio_default is
  'Testo di serie dell''email con cui si manda un documento al cliente. Stessi segnaposto dell''oggetto.';

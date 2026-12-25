-- PROPOSTA, NON APPLICATA. Logo, colore e contatti dell'azienda sulla pagina in cui firma il cliente (/firma-fea/:token).
--
-- `fea-documento-pubblico` non manda il logo e, quando il link è scaduto, annullato o rifiutato, risponde solo con l'errore:
-- il cliente non sa nemmeno a chi rivolgersi. La pagina chiama già questa funzione e, finché non c'è, mostra l'iniziale
-- dell'azienda e «rispondi all'email con cui hai ricevuto il link».
--
-- È pubblica di proposito: chi ha il token ha già ricevuto il documento da quell'azienda. Dà solo ciò che sta su ogni carta
-- intestata, mai il documento, il firmatario o lo stato della richiesta. Un token sconosciuto risponde null.
--
-- '#0EA5E9' è il valore di serie di anagrafica_azienda, non una scelta: senza scartarlo coprirebbe il colore vero dell'azienda.
--
-- Provata il 25/12/2026 nel laboratorio, da anon e in una transazione annullata: link scaduto, token sconosciuto, corto e vuoto.
--
-- Prima di applicarla: spostarla in supabase/migrations con una versione libera, aggiungere `firma_azienda_da_token` agli elenchi
-- di src/test/security/superficieAnon.test.ts e pagineTokenSenzaControlloCommerciale.test.ts, rigenerare types.ts.

create or replace function public.firma_azienda_da_token(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nome', coalesce(nullif(trim(c.name), ''), nullif(trim(a.ragione_sociale), '')),
    'logo', coalesce(nullif(trim(a.logo_url), ''), nullif(trim(c.logo_url), '')),
    'colore', coalesce(nullif(nullif(upper(trim(a.colore_primario)), ''), '#0EA5E9'), nullif(trim(c.brand_primary_color), '')),
    'telefono', coalesce(nullif(trim(c.phone), ''), nullif(trim(a.telefono), '')),
    'email', coalesce(nullif(trim(c.email), ''), nullif(trim(a.email), '')))
  from public.signature_requests r
  join public.companies c on c.id = r.company_id
  left join lateral (
    select x.ragione_sociale, x.logo_url, x.colore_primario, x.telefono, x.email
      from public.anagrafica_azienda x where x.company_id = r.company_id limit 1
  ) a on true
  where char_length(p_token) between 16 and 200 and r.token = p_token
$$;

revoke all on function public.firma_azienda_da_token(text) from public;
grant execute on function public.firma_azienda_da_token(text) to anon, authenticated;

insert into public.funzioni_pubbliche_di_proposito (nome, motivo)
values ('firma_azienda_da_token', 'Pagina di firma del cliente: logo e contatti dell''azienda che ha mandato il documento, dal token del link')
on conflict (nome) do nothing;

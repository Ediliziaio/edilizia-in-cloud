-- L'allarme «un documento è partito al cliente senza allegato» (30/11/2026).
--
-- PERCHÉ ESISTE. L'email della fattura è partita senza il PDF per mesi, e l'abbiamo
-- saputo dai clienti di un'impresa, non dal sistema. Oggi il codice è protetto da un
-- test (`src/test/logic/documentiInviatiConAllegato.test.ts`), ma un test guarda il
-- repository, non l'esercizio: se domani una funzione smette di allegare — una chiave
-- cambiata, un provider che rifiuta i file, una riscrittura frettolosa — nessuno se ne
-- accorgerebbe finché un cliente non telefona.
--
-- Qui il controllo guarda quello che è davvero uscito: `email_delivery_log.metadata`
-- porta `allegati` dal 30/11/2026 (`_shared/sendEmailUnified.ts`), scritto dal mittente
-- comune per TUTTE le funzioni. Il campo c'è solo quando un allegato c'è, quindi la sua
-- assenza su un invio che doveva portarne uno è il guasto.
--
-- Stato, idempotenza e cadenza stanno qui dentro, come per il credito AI e i backup:
-- due controlli in parallelo non mandano due email, e un controllo ogni ora non manda
-- un'email all'ora.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ─── Quali email devono portare un allegato ──────────────────────────────────
-- In tabella e non nel codice: il giorno in cui `invia-odv` imparerà ad allegare il PDF
-- che già archivia, si cambia una riga invece di pubblicare una funzione. Le eccezioni
-- restano scritte col loro motivo, così «non allega» non si confonde con «è rotto».
create table if not exists public.ops_email_allegato_atteso (
  template_type text primary key,
  atteso        boolean not null default true,
  descrizione   text not null,
  motivo        text,
  aggiornato_il timestamptz not null default now()
);

comment on table public.ops_email_allegato_atteso is
  'Quali email di documenti devono portare un allegato. Le righe con atteso = false sono le eccezioni note, col motivo.';

insert into public.ops_email_allegato_atteso (template_type, atteso, descrizione, motivo) values
  ('documento_send', true,  'Documento fiscale creato in Edilizia in Cloud', null),
  ('invoice_send',   true,  'Fattura importata da un altro gestionale', null),
  ('quote_signature', false, 'Preventivo da firmare',
   'Manda il link alla firma: il documento si apre e si firma online, allegarlo darebbe una copia non firmata.'),
  ('fea_invito_firma', false, 'Invito alla firma elettronica',
   'Come sopra: il documento vive nella pagina di firma.'),
  ('fea_firma_completata', false, 'Conferma di firma',
   'Avviso, non documento. La copia firmata si scarica dal portale.'),
  ('fea_firma_avvenuta_azienda', false, 'Conferma di firma all''azienda', 'Avviso interno.'),
  ('fea_otp', false, 'Codice per la firma', 'È un codice, non un documento.'),
  ('odv_invio', false, 'Ordine di variazione (lavori extra)',
   'Oggi manda solo il link: il PDF archiviato esiste e andrebbe allegato (censimento del 30/11/2026, lotto 4).'),
  ('giornale_dl_invio', false, 'Giornale dei lavori alla direzione lavori',
   'Oggi manda solo il link e nessun file esiste da allegare (censimento del 30/11/2026, lotto 3).')
on conflict (template_type) do nothing;

-- ─── L'allarme ───────────────────────────────────────────────────────────────
create table if not exists public.ops_allegati_allarme (
  id                uuid primary key default gen_random_uuid(),
  aperto_il         timestamptz not null default now(),
  chiuso_il         timestamptz,
  ultima_notifica   timestamptz,
  notifiche_inviate integer not null default 0,
  invii             integer not null default 0,
  dettagli          jsonb not null default '[]'::jsonb
);

comment on table public.ops_allegati_allarme is
  'Un allarme aperto alla volta per «documenti spediti senza allegato». Chiuso quando per una finestra intera non ne escono più.';

create unique index if not exists ops_allegati_allarme_uno_aperto
  on public.ops_allegati_allarme ((chiuso_il is null)) where chiuso_il is null;

alter table public.ops_email_allegato_atteso enable row level security;
alter table public.ops_allegati_allarme enable row level security;

drop policy if exists ops_email_allegato_atteso_servizio on public.ops_email_allegato_atteso;
create policy ops_email_allegato_atteso_servizio on public.ops_email_allegato_atteso
  for all using ((select auth.role()) = 'service_role');

drop policy if exists ops_allegati_allarme_servizio on public.ops_allegati_allarme;
create policy ops_allegati_allarme_servizio on public.ops_allegati_allarme
  for all using ((select auth.role()) = 'service_role');

drop policy if exists ops_email_allegato_atteso_super on public.ops_email_allegato_atteso;
create policy ops_email_allegato_atteso_super on public.ops_email_allegato_atteso
  for select using ((select public.has_role(auth.uid(), 'super_admin'::app_role)));

drop policy if exists ops_allegati_allarme_super on public.ops_allegati_allarme;
create policy ops_allegati_allarme_super on public.ops_allegati_allarme
  for select using ((select public.has_role(auth.uid(), 'super_admin'::app_role)));

/**
 * Il controllo. Guarda la finestra appena passata, decide, e scrive lo stato.
 *
 * Esiti:
 *   niente  — nessun invio scoperto, nessun allarme aperto
 *   avvisa  — c'è da mandare l'email (il primo avviso o un promemoria)
 *   aspetta — allarme già aperto e avvisato da poco
 *   risolto — l'allarme era aperto e per una finestra intera non sono più usciti
 *             invii senza allegato: si chiude e lo si dice
 */
create or replace function public.ops_allegati_allarme_controlla(
  p_ore            integer default 24,
  p_ore_promemoria integer default 12,
  p_anteprima      boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_da     timestamptz := now() - make_interval(hours => greatest(1, coalesce(p_ore, 24)));
  v_righe  jsonb;
  v_invii  integer;
  v_allarme public.ops_allegati_allarme;
begin
  select coalesce(jsonb_agg(r order by r->>'ultimo' desc), '[]'::jsonb), count(*)::int
    into v_righe, v_invii
  from (
    select jsonb_build_object(
             'template', l.template_type,
             'descrizione', coalesce(a.descrizione, l.template_type),
             'invii', count(*),
             'ultimo', max(l.sent_at),
             'esempio', min(l.subject)
           ) as r
      from public.email_delivery_log l
      join public.ops_email_allegato_atteso a on a.template_type = l.template_type
     where a.atteso
       and l.sent_at >= v_da
       and l.status in ('sent', 'delivered', 'opened', 'clicked')
       and not (l.metadata ? 'allegati')
     group by l.template_type, a.descrizione
  ) x;

  select * into v_allarme from public.ops_allegati_allarme where chiuso_il is null limit 1;

  -- Nessun invio scoperto: se c'era un allarme, è risolto.
  if v_invii = 0 then
    if v_allarme.id is null then
      return jsonb_build_object('azione', 'niente', 'invii', 0);
    end if;
    if p_anteprima then
      return jsonb_build_object('azione', 'risolto', 'invii', 0, 'allarme', v_allarme.id,
                                'aperto_il', v_allarme.aperto_il, 'dettagli', v_allarme.dettagli);
    end if;
    update public.ops_allegati_allarme set chiuso_il = now() where id = v_allarme.id;
    return jsonb_build_object('azione', 'risolto', 'invii', 0, 'allarme', v_allarme.id,
                              'aperto_il', v_allarme.aperto_il, 'dettagli', v_allarme.dettagli);
  end if;

  -- Allarme già aperto: si avvisa di nuovo solo dopo l'attesa dei promemoria.
  if v_allarme.id is not null then
    if not p_anteprima then
      update public.ops_allegati_allarme
         set invii = v_invii, dettagli = v_righe
       where id = v_allarme.id;
    end if;
    if v_allarme.ultima_notifica is not null
       and v_allarme.ultima_notifica > now() - make_interval(hours => greatest(1, coalesce(p_ore_promemoria, 12))) then
      return jsonb_build_object('azione', 'aspetta', 'invii', v_invii, 'allarme', v_allarme.id,
                                'dettagli', v_righe);
    end if;
    if p_anteprima then
      return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                                'avviso_numero', v_allarme.notifiche_inviate + 1, 'dettagli', v_righe);
    end if;
    update public.ops_allegati_allarme
       set ultima_notifica = now(), notifiche_inviate = notifiche_inviate + 1
     where id = v_allarme.id;
    return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                              'avviso_numero', v_allarme.notifiche_inviate + 1, 'dettagli', v_righe);
  end if;

  -- Allarme nuovo.
  if p_anteprima then
    return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'avviso_numero', 1, 'dettagli', v_righe);
  end if;
  insert into public.ops_allegati_allarme (invii, dettagli, ultima_notifica, notifiche_inviate)
       values (v_invii, v_righe, now(), 1)
    returning * into v_allarme;
  return jsonb_build_object('azione', 'avvisa', 'invii', v_invii, 'allarme', v_allarme.id,
                            'avviso_numero', 1, 'dettagli', v_righe);
end;
$$;

comment on function public.ops_allegati_allarme_controlla(integer, integer, boolean) is
  'Guarda gli invii di documenti partiti senza allegato nelle ultime ore e decide se avvisare. Usata da ops-canarino.';

revoke all on function public.ops_allegati_allarme_controlla(integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.ops_allegati_allarme_controlla(integer, integer, boolean) to service_role;

-- La ricerca è «per tipo, nelle ultime ore, senza il campo allegati».
create index if not exists email_delivery_log_senza_allegato_idx
  on public.email_delivery_log (template_type, sent_at desc)
  where not (metadata ? 'allegati');

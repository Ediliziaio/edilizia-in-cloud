-- La pagina pubblica di prenotazione non vedeva più gli slot occupati.
--
-- Dopo 20290801150400 le quattro viste pubbliche tornavano da proprietario, ma
-- `public_calendar_busy_slots` si fermava un passo più in là: «permission denied for
-- function aziende_con_permesso». Legge due viste d'appoggio che sono `security_invoker`
-- — e giustamente, perché le leggono anche gli utenti interni:
--   · `impegni_interni_persona`, letta da `unified_calendar_busy_slots`: da visitatore le
--     regole di riga di `order_external_teams` chiamano `aziende_con_permesso`, che `anon`
--     non può eseguire → 42501;
--   · `outlook_calendar_busy_slots`: da visitatore le regole di
--     `outlook_calendar_events` tornano zero righe IN SILENZIO — peggio dell'errore,
--     perché la pagina mostrava libero uno slot occupato e si prendeva la doppia
--     prenotazione.
--
-- Togliere l'invoker a quelle due aprirebbe la strada interna, quindi no. La pagina
-- pubblica riceve invece due viste d'appoggio tutte sue, in `private`, che girano da
-- proprietario, sono ristrette ai soli titolari di un calendario pubblico e attivo, e
-- proiettano il minimo indispensabile: persona, inizio, fine, tutto-il-giorno. Niente
-- oggetto dell'appuntamento, niente cliente, niente commessa, niente azienda. Su `private`
-- il visitatore non ha nemmeno USAGE: ci arriva solo attraverso la vista pubblica.
--
-- La preferenza del titolare resta quella di prima: chi ha `block_busy_slots` falso non
-- espone nessun impegno (la CTE `blocca`).
--
-- Provato in transazione annullata: il visitatore legge 1.719 intervalli occupati (prima:
-- 42501), non può leggere le viste d'appoggio («permission denied for schema private»), e
-- `unified_calendar_busy_slots` per l'utente interno resta identica.

SET LOCAL lock_timeout = '5s';

-- Copia che gira da PROPRIETARIO degli impegni interni, ristretta ai soli titolari di un
-- calendario pubblico e proiettata al minimo: niente commessa, niente azienda, niente
-- appuntamento, solo «questa persona è occupata da qui a qui». Serve perché
-- `public.impegni_interni_persona` è `security_invoker` — giustamente, perché la legge
-- anche `unified_calendar_busy_slots` per gli utenti interni — e da visitatore le regole
-- di riga di `order_external_teams` chiamano `aziende_con_permesso`, che `anon` non può
-- eseguire: la pagina pubblica moriva lì con 42501.
CREATE OR REPLACE VIEW private.impegni_titolari_pubblici AS
WITH titolari AS (
  SELECT DISTINCT mc.owner_id AS user_id
    FROM public.marketing_calendars mc
   WHERE mc.owner_id IS NOT NULL AND mc.booking_slug IS NOT NULL AND mc.is_active = true
), persone_operai AS (
  SELECT e.id AS employee_id, e.user_id FROM public.employees e WHERE e.user_id IS NOT NULL
  UNION
  SELECT h.employee_id, h.user_id FROM public.hr_profili h WHERE h.user_id IS NOT NULL AND h.employee_id IS NOT NULL
), persone_squadre AS (
  SELECT t.id AS squadra_id, t.leader_user_id AS user_id FROM public.external_teams t WHERE t.leader_user_id IS NOT NULL
  UNION
  SELECT c.squadra_id, h.user_id FROM public.squadre_componenti c JOIN public.hr_profili h ON h.id = c.hr_profilo_id WHERE h.user_id IS NOT NULL
), giorni_cantiere AS (
  SELECT p.user_id, COALESCE(f.start_date, o.work_start_date) AS dal,
         COALESCE(f.end_date, o.work_end_date, f.start_date, o.work_start_date) AS al
    FROM persone_operai p
    JOIN public.order_employees oe ON oe.employee_id = p.employee_id
    JOIN public.orders o ON o.id = oe.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = oe.phase_id
  UNION ALL
  SELECT p.user_id, COALESCE(s.dal, f.start_date, o.work_start_date),
         COALESCE(s.al, f.end_date, s.dal, f.start_date, o.work_end_date, o.work_start_date)
    FROM persone_squadre p
    JOIN public.squadre_commesse s ON s.squadra_id = p.squadra_id
    JOIN public.orders o ON o.id = s.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = s.phase_id
  UNION ALL
  SELECT p.user_id, COALESCE(f.start_date, o.work_start_date),
         COALESCE(f.end_date, o.work_end_date, f.start_date, o.work_start_date)
    FROM persone_squadre p
    JOIN public.order_external_teams x ON x.external_team_id = p.squadra_id
    JOIN public.orders o ON o.id = x.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = x.phase_id
)
SELECT COALESCE(a.assigned_to, a.booking_reserved_user_id) AS user_id,
       ((a.appointment_date + a.appointment_time) AT TIME ZONE COALESCE((SELECT c.timezone FROM public.marketing_calendars c WHERE c.id = a.calendar_id AND c.company_id = a.company_id), 'Europe/Rome')) AS start_at,
       ((a.appointment_date + COALESCE(a.appointment_end_time, a.appointment_time + '01:00:00'::interval)) AT TIME ZONE COALESCE((SELECT c.timezone FROM public.marketing_calendars c WHERE c.id = a.calendar_id AND c.company_id = a.company_id), 'Europe/Rome')) AS end_at,
       false AS tutto_il_giorno
  FROM public.appointments a
  JOIN titolari t ON t.user_id = COALESCE(a.assigned_to, a.booking_reserved_user_id)
 WHERE a.appointment_date IS NOT NULL AND a.appointment_time IS NOT NULL
   AND (COALESCE(lower(a.status), '') <> ALL (ARRAY['annullato','annullata','cancellato','cancellata','cancelled','canceled','disdetto','no_show']))
UNION ALL
SELECT g.user_id,
       (g.dal::timestamp without time zone AT TIME ZONE 'Europe/Rome') AS start_at,
       ((g.al + 1)::timestamp without time zone AT TIME ZONE 'Europe/Rome') AS end_at,
       true AS tutto_il_giorno
  FROM giorni_cantiere g
  JOIN titolari t ON t.user_id = g.user_id
 WHERE g.dal IS NOT NULL AND g.al IS NOT NULL AND g.al >= g.dal;

-- Stessa ragione per Outlook: `public.outlook_calendar_busy_slots` è invoker, e da
-- visitatore le regole di `outlook_calendar_events` tornavano zero righe in silenzio —
-- peggio di un errore, perché la pagina mostrava libero uno slot occupato.
CREATE OR REPLACE VIEW private.outlook_impegni_titolari_pubblici AS
SELECT e.user_id,
       e.start_time AS start_at,
       e.end_time AS end_at,
       e.is_all_day
  FROM public.outlook_calendar_events e
  JOIN (SELECT DISTINCT mc.owner_id AS user_id FROM public.marketing_calendars mc
         WHERE mc.owner_id IS NOT NULL AND mc.booking_slug IS NOT NULL AND mc.is_active = true) t
    ON t.user_id = e.user_id
 WHERE e.is_cancelled IS NOT TRUE
   AND (COALESCE(e.show_as, 'busy') <> ALL (ARRAY['free','workingElsewhere']))
   AND e.start_time IS NOT NULL AND e.end_time IS NOT NULL;

REVOKE ALL ON private.impegni_titolari_pubblici FROM PUBLIC, anon, authenticated;
REVOKE ALL ON private.outlook_impegni_titolari_pubblici FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE VIEW public.public_calendar_busy_slots AS
WITH titolari AS (
  SELECT DISTINCT mc.owner_id AS user_id
    FROM public.marketing_calendars mc
   WHERE mc.owner_id IS NOT NULL AND mc.booking_slug IS NOT NULL AND mc.is_active = true
), blocca AS (
  SELECT t.user_id FROM titolari t
    LEFT JOIN public.public_calendar_owner_prefs p ON p.user_id = t.user_id
   WHERE COALESCE(p.block_busy_slots, true) = true
)
SELECT 'google'::text AS provider, b.user_id, b.start_at, b.end_at, b.is_all_day
  FROM public.google_calendar_busy_slots b JOIN blocca ON blocca.user_id = b.user_id
UNION ALL
SELECT 'outlook'::text, b.user_id, b.start_at, b.end_at, b.is_all_day
  FROM private.outlook_impegni_titolari_pubblici b JOIN blocca ON blocca.user_id = b.user_id
UNION ALL
SELECT 'apple'::text, b.user_id, b.start_at, b.end_at, b.is_all_day
  FROM public.apple_calendar_busy_slots b JOIN blocca ON blocca.user_id = b.user_id
UNION ALL
SELECT 'interno'::text, i.user_id, i.start_at, i.end_at, i.tutto_il_giorno
  FROM private.impegni_titolari_pubblici i JOIN blocca ON blocca.user_id = i.user_id;

REVOKE ALL ON public.public_calendar_busy_slots FROM PUBLIC;
GRANT SELECT ON public.public_calendar_busy_slots TO anon, authenticated, service_role;

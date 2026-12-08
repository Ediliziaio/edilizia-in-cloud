-- 20290821220000_magazzino_scrittura_senza_assegnazioni.sql
--
-- Simulazioni per ruolo (07/12/2026, Demo Azienda 2): l'impiegata d'ufficio con «Modifica
-- magazzino» vede le 67 giacenze, ma carico, scarico e rettifica rispondono «Articolo di
-- magazzino non trovato».
--
-- Causa: le regole di scrittura su warehouse_stock e warehouse_movements (warehouse_can_write_v4,
-- 20290420125000) chiedono warehouse_location_allowed_v3, che per chi non è titolare pretende
-- un'assegnazione al magazzino (warehouse_assignments). Sulla piattaforma le assegnazioni attive
-- sono ZERO: 44 utenti con «Modifica magazzino», in 15 aziende, non possono scrivere in nessun
-- magazzino. La lettura invece segue un'altra regola, «chi non è legato a magazzini precisi vede
-- tutti quelli dell'azienda» (NOT is_warehouse_user() OR warehouse_id = ANY(get_my_warehouse_ids())),
-- quindi la pagina mostra la merce e i pulsanti, e lo scrivere fallisce con un messaggio fuorviante
-- (la SELECT … FOR UPDATE della funzione non trova la riga).
--
-- Correzione: la stessa regola della lettura. Chi in questa azienda non è legato a nessun
-- magazzino può operare su tutti i magazzini dell'azienda; chi è legato a uno o più magazzini
-- resta limitato a quelli. Il permesso resta controllato prima, da ogni chiamante
-- (warehouse_can_write_v4 → can_edit_warehouse; le funzioni v3 → warehouse_access_v2).
--
-- Prova in transazione annullata (Demo 2): impiegata con «Modifica magazzino» carica, scarica e
-- rettifica; call center e operaio senza permesso restano fuori; la stessa impiegata, legata a un
-- altro magazzino, non scrive più sul principale.
set local lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.warehouse_location_allowed_v3(p_company uuid, p_warehouse uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.warehouses WHERE id=p_warehouse AND company_id=p_company AND is_active) AND (
  coalesce(public.e_super_admin_dentro(p_company),false)
  OR (public.has_role(auth.uid(),'company_admin'::public.app_role) AND public.get_user_company_id(auth.uid())=p_company)
  OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=p_company AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text='company_admin')
  OR EXISTS(SELECT 1 FROM public.warehouse_assignments a WHERE a.warehouse_id=p_warehouse AND a.user_id=auth.uid() AND a.active)
  -- Chi non è legato a magazzini precisi di questa azienda li usa tutti (come in lettura).
  OR NOT EXISTS(SELECT 1 FROM public.warehouse_assignments a JOIN public.warehouses x ON x.id=a.warehouse_id
                 WHERE a.user_id=auth.uid() AND a.active AND x.company_id=p_company)
 )
$$;
REVOKE ALL ON FUNCTION public.warehouse_location_allowed_v3(uuid, uuid) FROM PUBLIC, anon, authenticated;

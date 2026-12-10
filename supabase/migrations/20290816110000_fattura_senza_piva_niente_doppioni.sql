-- Fatture ricevute senza partita IVA: niente doppioni (07/12/2026, docs/piano-magazzino-bolla-fattura.md,
-- lotto L0, difetti B2 e D4).
--
-- Il doppione di una fattura lo ferma ux_fatture_ricevute_natural (azienda, P.IVA, numero, data), che però
-- vale solo se la P.IVA c'è. Una fattura letta da un PDF senza P.IVA (fornitore estero, P.IVA non letta)
-- entrava ogni volta che la si caricava: il 24/11/2026 la stessa fattura di un fornitore estero è entrata
-- tre volte in due minuti, da tre file diversi, tutte dal lettore OCR (ai-fattura-ricevuta-ocr).
-- 3.560 fatture senza P.IVA in piattaforma; quella è l'unica tripla (anteprima del 07/12/2026).
--
-- Senza P.IVA, chi è il fornitore lo dice fornitore_id se c'è, altrimenti la ragione sociale normalizzata
-- (bolla_fornitore_norma: minuscole, senza forma societaria e punteggiatura; almeno 4 caratteri, sotto non
-- si decide nulla). Il numero si confronta normalizzato (bolla_numero_norma: «ZMAL/26/0043563» =
-- «ZMAL 26 0043563»), la data esatta. Il controllo sta sotto un lucchetto per azienda e numero: due
-- caricamenti nello stesso istante passano uno alla volta.
--
-- Le righe già presenti non si toccano: la tripla si sistema a parte, con chi la conosce.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.fattura_ricevuta_doppione_senza_piva(
  p_company uuid, p_escludi uuid, p_fornitore uuid, p_ragione text, p_numero text, p_data date)
 returns table(id uuid, stato text)
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select f.id, f.stato
    from public.fatture_ricevute f
   where f.company_id = p_company
     and f.id is distinct from p_escludi
     and coalesce(btrim(f.cedente_piva), '') = ''
     and f.data_fattura = p_data
     and public.bolla_numero_norma(p_numero) <> ''
     and public.bolla_numero_norma(f.numero_fattura) = public.bolla_numero_norma(p_numero)
     and (
       (p_fornitore is not null and f.fornitore_id = p_fornitore)
       or (length(public.bolla_fornitore_norma(p_ragione)) >= 4
           and public.bolla_fornitore_norma(f.cedente_ragione_sociale) = public.bolla_fornitore_norma(p_ragione))
     )
   order by f.created_at
   limit 1;
$function$;

comment on function public.fattura_ricevuta_doppione_senza_piva(uuid, uuid, uuid, text, text, date) is
  'La fattura senza P.IVA già registrata con lo stesso fornitore (anagrafica o ragione sociale normalizzata), numero normalizzato e data. La usano il trigger antidoppione e ai-fattura-ricevuta-ocr.';

revoke all on function public.fattura_ricevuta_doppione_senza_piva(uuid, uuid, uuid, text, text, date) from public, anon, authenticated;
grant execute on function public.fattura_ricevuta_doppione_senza_piva(uuid, uuid, uuid, text, text, date) to service_role;

create or replace function public.fattura_ricevuta_impedisci_doppione_senza_piva()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_numero text;
  v_trovata record;
begin
  if coalesce(btrim(new.cedente_piva), '') <> '' or new.data_fattura is null then return new; end if;
  v_numero := public.bolla_numero_norma(new.numero_fattura);
  if v_numero = '' then return new; end if;
  if new.fornitore_id is null and length(public.bolla_fornitore_norma(new.cedente_ragione_sociale)) < 4 then return new; end if;

  if tg_op = 'UPDATE'
     and new.company_id is not distinct from old.company_id
     and coalesce(btrim(old.cedente_piva), '') = ''
     and new.fornitore_id is not distinct from old.fornitore_id
     and public.bolla_fornitore_norma(new.cedente_ragione_sociale) = public.bolla_fornitore_norma(old.cedente_ragione_sociale)
     and public.bolla_numero_norma(old.numero_fattura) = v_numero
     and old.data_fattura is not distinct from new.data_fattura
  then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended('fattura:' || new.company_id::text || ':' || v_numero, 0));

  select * into v_trovata
    from public.fattura_ricevuta_doppione_senza_piva(new.company_id, new.id, new.fornitore_id,
                                                    new.cedente_ragione_sociale, new.numero_fattura, new.data_fattura);
  if found then
    raise exception using errcode = '23505',
      message = 'Fattura già registrata: stesso fornitore, numero ' || coalesce(new.numero_fattura, '') || ' del '
                || to_char(new.data_fattura, 'DD/MM/YYYY') || '. Aprila dall''elenco invece di caricarla di nuovo.',
      detail = 'fattura_ricevuta_doppione_senza_piva:' || v_trovata.id::text;
  end if;
  return new;
end $function$;

revoke all on function public.fattura_ricevuta_impedisci_doppione_senza_piva() from public, anon, authenticated;

drop trigger if exists trg_fattura_ricevuta_doppione_senza_piva on public.fatture_ricevute;
create trigger trg_fattura_ricevuta_doppione_senza_piva
  before insert or update of company_id, cedente_piva, cedente_ragione_sociale, fornitore_id, numero_fattura, data_fattura
  on public.fatture_ricevute
  for each row execute function public.fattura_ricevuta_impedisci_doppione_senza_piva();

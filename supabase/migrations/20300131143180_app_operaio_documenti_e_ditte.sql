-- Seguito di 20300131143170, trovato rifacendo come operaio ogni scrittura e ogni funzione
-- dell'app di cantiere (28/12/2026).
--
--  1. L'operaio non poteva caricare un proprio documento (patente, visita medica…), in
--     nessuna azienda: hr_documenti lo permette, ma il trigger che ne tiene lo storico
--     scriveva hr_personale_registro coi permessi di chi carica, e lì può scrivere solo chi
--     gestisce le persone. Il registro lo scrive il trigger, coi suoi diritti: chi può
--     caricare lo decidono già le regole di hr_documenti.
--  2. Nelle aziende con il ramo ristretto alcune funzioni definer (proposte di SAL delle
--     ditte, scambio documenti, ingressi degli operai esterni…) si rifiutavano per intero,
--     con commercial_rpc_assert_legacy. Ora controllano gli elementi ricevuti, come le altre.
--     Restano com'erano quelle che hanno già una versione ristretta tutta loro.
--  3. Le letture dell'app di cantiere vanno al corpo ufficiale: campo_chi_lavora,
--     campo_mie_fasi e campo_squadra_rapportino tornavano incomplete, senza errore.
-- Idempotente.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

ALTER FUNCTION public.hr_documento_storicizza() SECURITY DEFINER SET search_path='';
REVOKE ALL ON FUNCTION public.hr_documento_storicizza() FROM PUBLIC,anon,authenticated;

DO $m$
declare f record; def text; nuova text; numero text;
begin
 -- 2.
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where p.prosecdef and (n.nspname,p.proname) in (('public','confronto_sal_scrivi'),('public','ingresso_operaio_esterno'),
    ('public','profilo_operaio_esterno'),('public','proposta_sal_invia'),('public','proposta_sal_rispondi'),
    ('public','scambio_ditta_scrivi'),('public','generale_unita_ordina'),('private','appalto_sal_crea_per_contratto'),
    ('private','imposta_minimo_unita'),('private','magazzino_matricole_documento'),('private','salva_criteri_residui')) loop
  def:=pg_get_functiondef(f.oid);
  nuova:=regexp_replace(def,'(perform\s+)private\.commercial_rpc_assert_legacy\(([^;]*)\)\s*;','\1private.commercial_rpc_entita_visibili(\2,''edit'');','gi');
  if nuova<>def then execute nuova; end if;
 end loop;
 -- 3.
 for f in select p.oid,p.proname,oidvectortypes(p.proargtypes) firma from pg_proc p
   where p.pronamespace='public'::regnamespace and not p.prosecdef and p.prosrc like '%private.commercial_rls_rpc_%'
    and p.prosrc like '%private."commercial_raw_rpc_%'
    and p.proname in ('campo_chi_lavora','campo_mie_fasi','campo_squadra_rapportino','campo_mio_ruolo','campo_note_cantiere',
     'campo_quantita_sottofasi','campo_righe_ordine_stato','manodopera_diario','manodopera_operai','manodopera_operaio',
     'manodopera_operaio_mese','manodopera_squadre','manodopera_squadre_commessa','moduli_cantiere_uso','note_cantiere_elenco',
     'personale_costo','rapportini_costi','ufficio_altre_approvazioni','mezzi_viaggi_contesto','mezzi_giro_contesto',
     'arrivo_commessa','arrivo_da_spuntare') loop
  def:=pg_get_functiondef(f.oid);
  numero:=(regexp_match(def,'private\.commercial_rls_rpc_([0-9]+)\('))[1];
  nuova:=regexp_replace(def,'IF current_user<>''authenticated'' THEN (PERFORM private\.commercial_rpc_entita_visibili\(.*?,''(?:view|edit)''\);).*?END IF;',
   ' /* anche con current_user<>''authenticated'': chiamata da un''altra funzione */ \1');
  nuova:=replace(nuova,'private.commercial_rls_rpc_'||numero||'(','private.commercial_raw_rpc_'||numero||'(');
  if nuova like '%private."commercial_raw_rpc_%' or nuova not like '%private.commercial_raw_rpc_%' then
   raise exception 'Ingresso % di forma inattesa',f.proname using errcode='55000'; end if;
  execute format('grant execute on function private.commercial_raw_rpc_%s(%s) to authenticated',numero,f.firma);
  execute nuova;
 end loop;
end $m$;

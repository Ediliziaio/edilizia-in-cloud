-- Rendiconto giornaliero: le ore degli operai prendono il prezzo dal listino del committente anche quando
-- la commessa non ha ancora scelto la «voce delle ore».
--
-- Prima: il prezzo della manodopera partiva solo da orders.tariffa_manodopera_id, che si sceglie a mano
-- («Usa questa voce per tutte le ore di questa commessa»). Mezzi e ditte hanno la voce sulla loro scheda e
-- trovavano il prezzo del committente da soli; gli operai no. Su Impresa Vulcano il listino Techbau ha le
-- ore a 32 €/h per ogni operaio, ma le 40 commesse Techbau non avevano la voce delle ore: ogni operaio
-- aggiunto nasceva «prezzo da definire» (segnalato il 10/12/2026 sul rendiconto del 01/12, Castelletto
-- Ticino Uffici). Le commesse degli altri committenti avevano la voce scelta e il prezzo arrivava.
--
-- Ora: senza la voce della commessa, se il contratto che vale per la commessa (quello collegato, altrimenti
-- quello in vigore del committente, come in prezzo_voce_commessa_raw) ha le righe «manodopera» tutte sulla
-- stessa voce del listino generale, si usa quella. Se ce ne sono di diverse (operaio e specializzato a prezzi
-- diversi) non si indovina: resta la scelta a mano. La voce della commessa, se c'è, vince sempre.
-- Le copie sono due (accessi per riga e senza): si cambiano entrambe.
DO $mig$
DECLARE
  v_def text; v_firma text;
  a_sel constant text := 'select o.id, o.company_id, o.tariffa_manodopera_id into v_o';
  a_dec constant text := '  v_man jsonb;';
  a_man constant text := E'  select case when v_o.tariffa_manodopera_id is null then null';
  n_man constant text := E'  -- Senza la voce delle ore della commessa: quella del listino del committente, se è una sola.
  if v_o.tariffa_manodopera_id is null then
    select case when count(distinct at.tariffa_id) = 1 then min(at.tariffa_id::text)::uuid end into v_voce_ore
      from public.appalto_tariffe at
     where at.tipo = ''manodopera'' and at.attivo and at.tariffa_id is not null
       and (at.valido_dal is null or at.valido_dal <= v_data)
       and (at.valido_al is null or at.valido_al >= v_data)
       and at.contratto_id = (
         select c.id from public.appalto_contratti c
          where c.company_id = v_o.company_id
            and (c.id = v_o.appalto_contratto_id
                 or (v_o.customer_id is not null and c.committente_id = v_o.customer_id and c.attivo
                     and (c.valido_dal is null or c.valido_dal <= v_data)
                     and (c.valido_al is null or c.valido_al >= v_data)))
          order by coalesce(c.id = v_o.appalto_contratto_id, false) desc, c.valido_dal desc nulls last, c.id
          limit 1);
    v_o.tariffa_manodopera_id := v_voce_ore;
  end if;

';
BEGIN
  FOREACH v_firma IN ARRAY ARRAY[format('private.commercial_rls_rpc_%s(uuid,date)', to_regprocedure('public.rendiconto_voci_predefinite(uuid,date)')::oid), format('private.commercial_raw_rpc_%s(uuid,date)', to_regprocedure('public.rendiconto_voci_predefinite(uuid,date)')::oid)] LOOP
    -- Le copie nascono nel database di produzione, non dalle migrazioni: su un database nuovo non ci sono.
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position('v_voce_ore' in v_def) > 0 THEN RAISE NOTICE '% già aggiornata', v_firma; CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, a_sel, ''))) / length(a_sel) <> 1
       OR (length(v_def) - length(replace(v_def, a_dec, ''))) / length(a_dec) <> 1
       OR (length(v_def) - length(replace(v_def, a_man, ''))) / length(a_man) <> 1 THEN
      RAISE EXCEPTION 'punti di aggancio non trovati o non unici in %: la funzione è cambiata', v_firma;
    END IF;
    v_def := replace(v_def, a_sel, 'select o.id, o.company_id, o.tariffa_manodopera_id, o.customer_id, o.appalto_contratto_id into v_o');
    v_def := replace(v_def, a_dec, a_dec || E'\n  v_voce_ore uuid;');
    v_def := replace(v_def, a_man, n_man || a_man);
    EXECUTE v_def;
  END LOOP;
END
$mig$;

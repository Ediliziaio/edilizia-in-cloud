-- Programmazione: ripubblicare una giornata passata non toglie il capocantiere a chi lo è adesso.
--
-- Con 20291226100000 il capocantiere messo dalla programmazione segue il capo del giorno
-- pubblicato. Ma ripubblicando un giorno già passato (per correggerlo) il capocantiere tornava
-- al capo di quel giorno e lo toglieva a chi era stato messo da una giornata più recente.
-- Ora subentra solo se la giornata pubblicata non è più vecchia dell'ultima del capocantiere
-- attuale (data_fine_prevista della sua riga, che la pubblicazione allunga a ogni giorno).
-- Altrimenti il capo di quel giorno entra come operaio, come quando il capocantiere è messo a mano.
--
-- Stesso metodo della 20291226100000: si sostituisce un solo punto nel corpo vivo, che deve
-- comparire una volta sola. Si può rilanciare: se è già applicata non fa niente.

DO $capocantiere_data$
DECLARE
  v_oid  oid;
  v_def  text;
  c_prima CONSTANT text := 'and a.is_capocantiere and a.da_programmazione and a.user_id <> c.user_id';
  c_dopo  CONSTANT text := 'and a.is_capocantiere and a.da_programmazione and a.user_id <> c.user_id
     and coalesce(a.data_fine_prevista, p_giorno) <= p_giorno -- capocantiere_non_torna_indietro';
BEGIN
  v_oid := private.programmazione_sorgente_nativa('public.programmazione_pubblica(uuid,date,integer)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'capocantiere: programmazione_pubblica(uuid,date,integer) non trovata';
  END IF;
  v_def := pg_get_functiondef(v_oid);

  IF strpos(v_def, 'capocantiere_non_torna_indietro') > 0 THEN
    RAISE NOTICE 'capocantiere: data già controllata';
    RETURN;
  END IF;
  IF strpos(v_def, 'capocantiere_segue_il_capo (20291226100000)') = 0 THEN
    RAISE EXCEPTION 'capocantiere: manca la 20291226100000';
  END IF;
  IF (length(v_def) - length(replace(v_def, c_prima, ''))) / length(c_prima) <> 1 THEN
    RAISE EXCEPTION 'capocantiere: il punto da sostituire non c''è una volta sola';
  END IF;

  EXECUTE replace(v_def, c_prima, c_dopo);
  RAISE NOTICE 'capocantiere: programmazione_pubblica aggiornata';
END
$capocantiere_data$;

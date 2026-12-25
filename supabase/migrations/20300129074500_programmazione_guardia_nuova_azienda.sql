-- La guardia della Programmazione (20290805100000) scatta anche quando nasce un'azienda: il trigger
-- create_default_governance_settings scrive la riga vuota delle impostazioni e la guardia pretende che chi crea sia già
-- amministratore dell'azienda che sta nascendo. Risultato: 42501 per ogni azienda creata da un utente collegato
-- (registrazione gratuita start_free_workspace, import CSV del superadmin). Una riga senza configurazione non configura
-- niente: passa. Il resto della guardia non cambia, e il mittente delle email resta gestito dal server.
set local lock_timeout = '3s';
set local statement_timeout = '15s';

do $correzione$
declare
  d text := pg_get_functiondef('private.programmazione_config_guardia()'::regprocedure);
  prima text := E'if auth.uid()is not null then\n  perform private.programmazione_incarichi_autorizza(new.company_id,true);';
  dopo text := E'if tg_op=''INSERT''and new.programmazione is null and new.programmazione_email_owner is null and new.programmazione_eventi_email_owner is null then return new;end if;\n ';
begin
  if position(dopo in d) > 0 then return; end if;
  if position(prima in d) = 0 then raise exception 'programmazione_config_guardia non è quella attesa: correzione non applicata'; end if;
  execute replace(d, prima, dopo || prima);
end
$correzione$;

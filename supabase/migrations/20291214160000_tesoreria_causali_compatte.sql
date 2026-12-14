-- Additive fallback only. Preserve the existing rules, including local updates.
do $patch$
declare
 d text := pg_get_functiondef('private.tes_natura_causale(text,boolean,text,text,text)'::regprocedure);
 marker text := 'ELSE jsonb_build_object(''natura'',''sconosciuta'',''regola'',''N-NESSUNA''';
begin
 if position('N-PAGA-COMPATTA' in d)>0 then return; end if;
 if position(marker in d)=0 then raise exception 'Regole causali inattese'; end if;
 execute replace(d,marker,$rules$
 WHEN p_cred IS FALSE AND private.tes_norm(p_descrizione) ~ '([a-z0-9]stipendio\M|\m(busta paga|retribuzione mensile|netto in busta)\M)'
 AND n !~ '\m(fattura|fatture|fatt|ft|commissione|commissioni|spese|storno|rimborso|prestito|cessione|pignoramento|consulenza|assicurazione|servizio|elaborazione)\M'
 THEN jsonb_build_object('natura','stipendi','regola','N-PAGA-COMPATTA','versione',1,'mancante','Verifica il netto del cedolino e il beneficiario prima di chiudere.')
 WHEN n ~ '\m(acconto|tranche|pagamento parziale)\M' AND n !~ '\m(ritenuta|rit|fiscale|iva|imposte|tributi|irpef|f24|imposta|inps|saldo)\M'
 THEN jsonb_build_object('natura','possibile_acconto','regola','N-ACCONTO-VERIFICA','versione',1,'mancante','Verifica la rata e il residuo del documento prima di assegnare la quota.')
 $rules$ || marker);
end $patch$;

-- Elenco del team: le attività nate dalle automazioni con priorità «media» valgono «normale», come nella scheda.
-- Senza, il filtro «Normale» le salta e l'ordine per priorità le mette in fondo.
-- Non si riscrivono le righe: un UPDATE su tasks farebbe ripartire automazioni, webhook e avvisi.
-- Ripristino: rieseguire 20291224110000_attivita_regia_perimetro.sql.
set local lock_timeout = '3s';
do $$
declare
 firma constant regprocedure := 'public.attivita_elenco_pagina(uuid,jsonb,integer,integer,boolean,date)';
 prima constant text := 't.status,t.priority,t.category';
 dopo constant text := 't.status,case when t.priority in (''bassa'',''alta'',''urgente'') then t.priority else ''normale'' end as priority,t.category';
 corpo text := pg_get_functiondef(firma);
begin
 if position(dopo in corpo) > 0 then return; end if;
 if position(prima in corpo) = 0 then raise exception 'attivita_elenco_pagina: testo atteso non trovato'; end if;
 execute replace(corpo, prima, dopo);
end $$;

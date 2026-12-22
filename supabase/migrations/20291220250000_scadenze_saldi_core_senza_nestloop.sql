-- scadenzario_fonti su Best Infissi (2.325 scadenze): 7,5 s, a un passo dagli 8 s di authenticated.
-- In private.scadenze_saldi_core_scoped le CTE materializzate (senza statistiche) facevano scegliere
-- al planner un Nested Loop fra fatture e scadenze: 2.136 x 2.183 righe, 1,7 s solo per la CTE `rate`.
-- Con i join hash la stessa query passa da 1.918 ms a 191 ms. Stesso testo, stesso risultato: cambia
-- solo il piano. scadenzario_fonti: 7,5 s -> 3,4 s.
alter function private.scadenze_saldi_core_scoped(uuid, uuid[]) set enable_nestloop = off;

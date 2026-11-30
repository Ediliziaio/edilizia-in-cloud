-- Una pagina di giornale nasceva già «visibile al cliente»: il valore predefinito della colonna era
-- `true`. Chi la scriveva e poi la firmava la mandava al portale del committente senza averlo scelto.
-- (La bozza automatica scriveva `false` apposta; quelle scritte a mano no.)
-- Da qui in avanti nasce NON visibile: si accende quando lo si decide.
-- Le pagine già esistenti non si toccano: sono dati dei clienti, li cambiano loro.
alter table public.giornale_lavori alter column visibile_cliente set default false;

-- 25/12/2026. Il trigger validate_office_task (security invoker) chiama private.commessa_dell_azienda, che dalla migrazione
-- 20290629100100 è eseguibile solo da `authenticated`. Le funzioni del server scrivono con service_role: ogni
-- INSERT o UPDATE su un'attività d'ufficio legata a una commessa falliva con 42501, comprese quelle delle automazioni.
-- La funzione risponde solo sì o no e service_role legge già orders: il permesso non apre niente di nuovo.
set local lock_timeout = '3s';
grant execute on function private.commessa_dell_azienda(uuid, uuid) to service_role;

-- Attivazione separata e facoltativa. Il collaudo usa cron disabilitato.
select cron.schedule('tesoreria-controlli-quotidiani','15 4 * * *','select private.tes_giornaliero()');

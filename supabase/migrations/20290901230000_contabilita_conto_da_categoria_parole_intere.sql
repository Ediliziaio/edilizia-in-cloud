-- «gasolio» conteneva «gas» e finiva su Utenze (30.04) prima dei carburanti; «retribuzioni» e «TFR» non
-- corrispondevano a niente e finivano su Acquisto materiali (30.01). Ora i carburanti vengono prima delle utenze,
-- «gas» e «acqua» valgono solo come parole intere, e retribuzioni/TFR vanno al costo del personale.
CREATE OR REPLACE FUNCTION public.contabilita_conto_da_categoria(p_categoria text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN c ~ 'subappalt' THEN '30.02'
    WHEN c ~ '(cassa edile|edilcass|cnce)' THEN '30.11'
    WHEN c ~ '(pompagg|autopompa|betonpompa|nolegg|noli|leasing|locazione attrezz)' THEN '30.06'
    WHEN c ~ '(consumo)' THEN '30.08'
    WHEN c ~ '(attrezz|utensil)' THEN '30.09'
    WHEN c ~ '(trasport|spedizion)' THEN '30.13'
    WHEN c ~ '(carbur|gasol|benzin|veicol|automezz)' THEN '30.05'
    WHEN c ~ '(utenz|energia|\mgas\M|\macqua\M)' THEN '30.04'
    WHEN c ~ '(affitt|locazion)' THEN '30.07'
    WHEN c ~ '(stipend|personale|dipendent|salari|retribuz|\mtfr\M)' THEN '30.10'
    WHEN c ~ '(inps|inail|contribut|previdenz)' THEN '30.11'
    WHEN c ~ '(tass|impost|tribut)' THEN '30.40'
    WHEN c ~ '(banc|interess|commission)' THEN '40.02'
    WHEN c ~ '(consulen|commercialist|professional|software|marketing|telefon|cancelleria|servizi|assicuraz|manutenz|viagg|trasfert|pubblicit)' THEN '30.03'
    ELSE '30.01'
  END
  FROM (SELECT lower(coalesce(p_categoria, '')) AS c) x;
$function$;

-- Prima nota paghe dal modello Excel/CSV (Lotto 5 del piano di correzione paghe).
--
-- Chi non usa un programma che stampa lo STPRIM compila il modello della pagina (stesse grandezze,
-- con il nome che hanno su qualunque prospetto). Il browser ne ricava la prima nota nella forma di
-- sempre, con `formato: 'modello'`; il server la controlla con le stesse regole (`private.paghe_voci`,
-- F24 codice per codice). Cambia solo l'originale da archiviare: per il modello è il file compilato
-- (.xlsx, cioè un archivio zip, oppure CSV in UTF-8 che comincia col titolo del modello), non un PDF.
-- L'impronta resta quella del file, e il file resta l'unico ammesso per quell'impronta.

create or replace function private.paghe_originale_ammesso(p_doc bytea, p_formato text)
returns boolean language plpgsql immutable set search_path to '' as $$
declare testo text;
begin
  if p_doc is null or octet_length(p_doc) > 10485760 then return false; end if;
  if p_formato is null then return substring(p_doc from 1 for 5) = convert_to('%PDF-','UTF8'); end if;
  if p_formato <> 'modello' or octet_length(p_doc) > 1048576 then return false; end if;
  if substring(p_doc from 1 for 4) = '\x504b0304'::bytea then return true; end if;
  begin
    testo := convert_from(p_doc, 'UTF8');
  exception when others then return false;
  end;
  -- Alcuni programmi (LibreOffice con «virgolette a tutte le celle») mettono fra virgolette anche il titolo.
  return ltrim(testo, chr(65279) || '"') like 'Prima nota paghe%';
end $$;
revoke all on function private.paghe_originale_ammesso(bytea,text) from public, anon, authenticated;

create or replace function pg_temp.sostituisci(src text, vecchio text, nuovo text, n int) returns text language plpgsql as $f$
begin
  if strpos(src, nuovo) > 0 then return src; end if;
  if strpos(src, vecchio) > 0 and (length(src)-length(replace(src,vecchio,'')))/length(vecchio)=1 then return replace(src, vecchio, nuovo); end if;
  raise exception 'paghe_mese: versione inattesa (sostituzione %)', n;
end $f$;
do $patch$
declare src text := pg_get_functiondef('public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure);
begin
  src := pg_temp.sostituisci(src,
    $o1$if substring(documento from 1 for 5)<>convert_to('%PDF-','UTF8') or encode(sha256(documento),'hex')<>impr or octet_length(documento)>10485760 then raise exception 'Originale PDF non valido';end if;$o1$,
    $n1$if not private.paghe_originale_ammesso(documento,nota->>'formato') or encode(sha256(documento),'hex')<>impr then raise exception 'Originale PDF non valido';end if;$n1$, 1);
  execute src;
end $patch$;

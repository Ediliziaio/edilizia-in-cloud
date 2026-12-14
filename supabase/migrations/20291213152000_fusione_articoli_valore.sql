-- Protezione della procedura esistente sotto i suoi lock, prima dello spostamento delle FK.
-- Non decide un criterio di valorizzazione e non libera prenotazioni per conto dell'utente.
set local lock_timeout='3s';
do $patch$
declare
  f regprocedure := 'public.magazzino_unisci_articoli(uuid,uuid[])'::regprocedure;
  originale text;
  punto text := 'somma := somma + coalesce(a.quantity, 0);';
  guardia text := $verifica$if coalesce(a.quantity_reserved,0) <> 0 or coalesce(t.quantity_reserved,0) <> 0 then
      raise exception 'Verifica le prenotazioni prima di unire questi articoli.' using errcode='PT409';
    end if;
    if a.quantity is null or t.quantity is null or a.quantity < 0 or t.quantity < 0
       or (a.quantity <> 0 and a.unit_cost is distinct from t.unit_cost) then
      raise exception 'Verifica giacenze e costi unitari prima della fusione. Il valore delle scorte deve restare invariato.' using errcode='PT409';
    end if;
    if (nullif(btrim(a.internal_code),'') is not null and a.internal_code is distinct from t.internal_code)
       or (nullif(btrim(a.barcode),'') is not null and a.barcode is distinct from t.barcode) then
      raise exception 'Conserva i codici e i barcode distinti prima della fusione.' using errcode='PT409';
    end if;
    $verifica$;
begin
  select prosrc into strict originale from pg_catalog.pg_proc where oid=f;
  if position(guardia || punto in originale)>0 then return; end if;
  if md5(originale)<>'8582722acc4a882094cfee637679687f' or position(punto in originale)=0 then
    raise exception 'Versione della procedura di fusione da verificare';
  end if;
  execute replace(pg_catalog.pg_get_functiondef(f),originale,replace(originale,punto,guardia || punto));
end $patch$;

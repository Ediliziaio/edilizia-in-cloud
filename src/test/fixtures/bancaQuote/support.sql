
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function auth.role() returns text language sql stable as $$select coalesce(current_setting('test.role',true),'authenticated')$$;
 create function user_can_access_company(uuid) returns boolean language sql stable as $$select $1=nullif(current_setting('test.company',true),'')::uuid and auth.uid() is not null$$;
 create function utente_sola_lettura(uuid) returns boolean language sql stable as $$select coalesce(current_setting('test.readonly',true),'false')='true'$$;
 create function contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$select public.user_can_access_company($1) and not public.utente_sola_lettura($1)$$;
 create function richiedi_riconciliazione_banca(uuid) returns void language plpgsql as $$begin if not public.contabilita_puo_scrivere($1) then raise exception 'Accesso negato' using errcode='42501';end if;end$$;
 create function puo_incassare_fatture(uuid) returns boolean language sql stable as $$select public.contabilita_puo_scrivere($1)$$;
 create function puo_gestire_scadenze(uuid) returns boolean language sql stable as $$select public.contabilita_puo_scrivere($1)$$;
 create function has_permission_for_company(uuid,text,uuid) returns boolean language sql stable as $$select public.contabilita_puo_scrivere($3)$$;
 create function ai_is_service_role() returns boolean language sql stable as $$select false$$;
 create function puo_vedere_scadenze(uuid) returns boolean language sql stable as $$select public.contabilita_puo_scrivere($1)$$;
 create function private.bank_operativa_access(uuid,boolean) returns void language plpgsql as $$begin perform public.richiedi_riconciliazione_banca($1);end$$;
 create function private.fattura_importata_verifica_commesse(uuid,uuid) returns void language plpgsql as $$begin perform public.richiedi_riconciliazione_banca($1);end$$;
 create function private.fattura_verifica_commesse_accesso(uuid,uuid) returns void language plpgsql as $$begin perform public.richiedi_riconciliazione_banca($1);end$$;
 create function private.banca_uscita_verifica_commesse(uuid,text,uuid) returns void language plpgsql as $$begin perform public.richiedi_riconciliazione_banca($1);end$$;
 create function private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean) returns void language sql as $$select$$;
 create function contabilita_prima_nota_gemelle(uuid) returns table(id uuid) language sql as $$select null::uuid where false$$;
 create function contabilita_data_utile(uuid,date) returns date language sql stable as $$select greatest($2,(select stampato_fino_al+1 from contabilita_esercizi where company_id=$1 and anno=extract(year from $2)))$$;
 create function contabilita_rivedi_provvisoria(uuid,jsonb,text) returns boolean language sql as $$select false$$;

 create function private.anticipi_compensazioni_al(uuid,date) returns table(costo_id uuid,importo numeric) language sql as $$select null::uuid,0::numeric where false$$;
 create function private.fornitore_residuo_rata(r public.rate_fornitori) returns numeric language sql stable as $$select r.importo-coalesce((select sum(br.matched_amount) from public.bank_reconciliations br where br.rata_fornitore_id=r.id and br.unmatched_at is null),0)$$;
 create function private.fornitore_residuo_rata_con_anticipi(rate_fornitori,numeric) returns numeric language sql as $$select ($1).importo-coalesce($2,0)$$;
 create function private.fatture_ricevute_calcola_saldi(uuid,uuid,uuid) returns table(id uuid,residuo numeric,rate_totali bigint) language sql stable as $$select f.id,f.netto_a_pagare-coalesce((select sum(br.matched_amount) from public.bank_reconciliations br where br.company_id=$1 and br.fattura_ricevuta_id=f.id and br.unmatched_at is null),0),0::bigint from public.fatture_ricevute f where f.company_id=$1 and ($3 is null or f.id=$3)$$;
 create function e_nota_credito_ricevuta(text) returns boolean language sql as $$select $1 in('TD04','TD08')$$;
 create function e_autofattura_ricevuta(text) returns boolean language sql as $$select $1 in('TD16','TD17','TD18','TD19')$$;

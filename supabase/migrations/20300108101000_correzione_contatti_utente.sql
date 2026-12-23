-- Correzione di nome e telefono di un utente dalla directory del super admin (/admin/utenti).
--
-- 1. admin_correggi_contatti: solo super admin, con registro e controllo della versione della
--    riga (se qualcuno l'ha cambiata intanto, non si sovrascrive). L'email NON passa da qui:
--    è la credenziale di accesso e la cambia la edge function admin-manage-login.
-- 2. allinea_telefono_personale: il numero corretto da un super admin arriva anche alla scheda
--    dipendente e HR. Prima valeva solo per l'amministratore dell'azienda e i numeri divergevano.
--    È l'unica differenza rispetto a 20291214151902.
-- Nessuna riga esistente viene modificata.

create or replace function public.allinea_telefono_personale() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 c uuid:=new.company_id; u uuid; e uuid; h uuid; tel text;
begin
 if c is null or pg_trigger_depth()>1 then return new; end if;
 if tg_table_name='hr_profili' then
   h:=new.id; e:=new.employee_id; u:=new.user_id; tel:=nullif(trim(new.telefono),'');
   if tg_op='UPDATE' and new.telefono is not distinct from old.telefono
     and new.user_id is not distinct from old.user_id and new.employee_id is not distinct from old.employee_id then return new; end if;
 elsif tg_table_name='employees' then
   e:=new.id; u:=new.user_id; tel:=nullif(trim(new.phone),'');
   if tg_op='UPDATE' and new.phone is not distinct from old.phone and new.user_id is not distinct from old.user_id then return new; end if;
 else
   u:=new.id; tel:=nullif(trim(new.phone),'');
   if tg_op='UPDATE' and new.phone is not distinct from old.phone then return new; end if;
 end if;
 -- Chi modifica la propria anagrafica HR non può attribuirsi il telefono di un altro account.
 if not (coalesce(auth.role()='service_role',false) or coalesce(public.is_super_admin(auth.uid()),false) or coalesce(public.e_amministratore_di(c),false)
   or (tg_table_name='profiles' and auth.uid() is not null and auth.uid()=u)) then return new; end if;
 if e is not null then
   select coalesce(u,x.user_id) into u from public.employees x where x.id=e and x.company_id=c
    and (u is null or x.user_id is null or x.user_id=u);
   if not found then return new; end if;
 elsif u is not null then
   if (select count(*) from public.employees x where x.company_id=c and x.user_id=u)>1 then return new; end if;
   select x.id into e from public.employees x where x.company_id=c and x.user_id=u;
 end if;
 if u is null and e is null then return new; end if;
 if (select count(*) from public.hr_profili x where x.company_id=c and (x.user_id=u or x.employee_id=e))>1 then return new; end if;
 if exists(select from public.hr_profili x where x.company_id=c and (x.user_id=u or x.employee_id=e)
   and ((u is not null and x.user_id is not null and x.user_id<>u) or (e is not null and x.employee_id is not null and x.employee_id<>e))) then return new; end if;
 -- Al collegamento importa l'account esistente, senza sostituire numeri discordanti.
 if tg_op='INSERT' or (tg_table_name='hr_profili' and (to_jsonb(new)->>'user_id' is distinct from to_jsonb(old)->>'user_id'
   or to_jsonb(new)->>'employee_id' is distinct from to_jsonb(old)->>'employee_id'))
   or (tg_table_name='employees' and to_jsonb(new)->>'user_id' is distinct from to_jsonb(old)->>'user_id') then
   if u is not null then
     select nullif(trim(x.phone),'') into tel from public.profiles x where x.id=u and x.company_id=c;
   end if;
   if tel is null then return new; end if;
   update public.hr_profili x set telefono=tel,updated_at=now() where x.company_id=c and (x.user_id=u or x.employee_id=e) and nullif(trim(x.telefono),'') is null;
   update public.employees x set phone=tel where x.company_id=c and x.id=e and x.user_id=u and nullif(trim(x.phone),'') is null;
   return new;
 end if;
 if tg_table_name<>'profiles' then
   update public.profiles x set phone=tel where x.company_id=c and x.id=u and x.phone is distinct from tel;
 end if;
 if tg_table_name<>'employees' then
   update public.employees x set phone=tel where x.company_id=c and x.id=e and (x.user_id=u or x.user_id is null) and x.phone is distinct from tel;
 end if;
 if tg_table_name<>'hr_profili' then
   update public.hr_profili x set telefono=tel,updated_at=now() where x.company_id=c and (x.user_id=u or x.employee_id=e) and x.telefono is distinct from tel;
 end if;
 return new;
end $$;

CREATE OR REPLACE FUNCTION public.admin_correggi_contatti(p_user_id uuid, p_nome text, p_cognome text, p_telefono text, p_versione integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_prima public.profiles%ROWTYPE;
  v_nome text := regexp_replace(btrim(COALESCE(p_nome, '')), '\s+', ' ', 'g');
  v_cognome text := regexp_replace(btrim(COALESCE(p_cognome, '')), '\s+', ' ', 'g');
  v_telefono text := NULLIF(regexp_replace(btrim(COALESCE(p_telefono, '')), '\s+', ' ', 'g'), '');
  v_modifiche jsonb := '[]'::jsonb;
  v_versione integer;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Riservato al super admin' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_prima FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utente non trovato' USING ERRCODE = 'P0002';
  END IF;
  IF v_prima.version IS DISTINCT FROM p_versione THEN
    RAISE EXCEPTION 'Questi dati sono stati cambiati da qualcun altro mentre li modificavi. Riapri la modifica e riprova.' USING ERRCODE = 'PT409';
  END IF;
  IF v_nome = '' AND v_cognome = '' THEN
    RAISE EXCEPTION 'Scrivi almeno il nome o il cognome.' USING ERRCODE = '22023';
  END IF;
  IF length(v_nome) > 100 OR length(v_cognome) > 100 THEN
    RAISE EXCEPTION 'Nome o cognome troppo lungo.' USING ERRCODE = '22023';
  END IF;
  -- Un numero vecchio scritto male non impedisce di correggere il nome.
  IF v_telefono IS DISTINCT FROM NULLIF(v_prima.phone, '') AND v_telefono IS NOT NULL
     AND (v_telefono !~ '^[+]?[0-9 ()./-]+$' OR length(regexp_replace(v_telefono, '\D', '', 'g')) NOT BETWEEN 6 AND 15) THEN
    RAISE EXCEPTION 'Numero di telefono non valido.' USING ERRCODE = '22023';
  END IF;

  IF v_nome IS DISTINCT FROM v_prima.first_name OR v_cognome IS DISTINCT FROM v_prima.last_name THEN
    v_modifiche := v_modifiche || jsonb_build_object('campo', 'Nome',
      'da', btrim(v_prima.first_name || ' ' || v_prima.last_name), 'a', btrim(v_nome || ' ' || v_cognome));
  END IF;
  IF v_telefono IS DISTINCT FROM NULLIF(v_prima.phone, '') THEN
    v_modifiche := v_modifiche || jsonb_build_object('campo', 'Telefono', 'da', v_prima.phone, 'a', v_telefono);
  END IF;
  IF v_modifiche = '[]'::jsonb THEN
    RETURN jsonb_build_object('ok', true, 'modificato', false, 'versione', v_prima.version);
  END IF;

  UPDATE public.profiles SET first_name = v_nome, last_name = v_cognome, phone = v_telefono
   WHERE id = p_user_id RETURNING version INTO v_versione;
  INSERT INTO public.admin_audit_log (user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'update_user_contacts', 'user', p_user_id::text, jsonb_build_object('modifiche', v_modifiche));
  RETURN jsonb_build_object('ok', true, 'modificato', true, 'versione', v_versione);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_correggi_contatti(uuid,text,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_correggi_contatti(uuid,text,text,text,integer) TO authenticated;

create or replace function public.paghe_associa_archivio(p_company uuid,p_documento uuid,p_profilo uuid)
returns void language plpgsql security definer set search_path='' as $$
declare d public.hr_paghe_documenti; p public.hr_profili;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.is_super_admin(auth.uid()) is not false
 or public.get_effective_company_id() is distinct from p_company
 or public.e_amministratore_di(p_company) is not true or public.contabilita_puo_scrivere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 select * into p from public.hr_profili where id=p_profilo and company_id=p_company for update;
 if not found or p.employee_id is null or not exists(select from public.employees e where e.id=p.employee_id and e.company_id=p_company and (e.user_id is null or p.user_id is null or e.user_id=p.user_id))
 then raise exception 'Verifica il collegamento del profilo alla persona.';end if;
 select * into d from public.hr_paghe_documenti where id=p_documento and company_id=p_company and tipo='cedolino'
 and sostituito_da is null and pubblicato_at is null and visto_at is null and cedolino_id is null and employee_id is null and hr_profilo_id is null
 and mese between 1 and 12 and anno is not null and split_part(file_path,'/',1)=p_company::text for update;
 if not found then raise exception 'Documento non disponibile o già associato.'; end if;
 if nullif(trim(d.codice_fiscale_letto),'') is null or upper(trim(d.codice_fiscale_letto)) is distinct from upper(trim(p.codice_fiscale))
 or exists(select from public.hr_profili h where h.company_id=p_company and h.id<>p.id and upper(trim(h.codice_fiscale))=upper(trim(p.codice_fiscale)))
 then raise exception 'Verifica il codice fiscale. Serve un solo profilo corrispondente.';end if;
 if exists(select from public.hr_cedolini h where h.company_id=p_company and h.employee_id=p.employee_id and h.anno=d.anno and h.mese=d.mese)
 or exists(select from public.hr_paghe_documenti a where a.company_id=p_company and a.id<>d.id and a.anno=d.anno and a.mese=d.mese and a.tipo='cedolino' and a.sostituito_da is null and (a.employee_id=p.employee_id or a.hr_profilo_id=p.id or upper(trim(a.codice_fiscale_letto))=upper(trim(p.codice_fiscale))))
 then raise exception 'Esiste già una busta per questa persona nel mese.';end if;
 update public.hr_paghe_documenti set hr_profilo_id=p.id,employee_id=p.employee_id,per_dipendente=false where id=d.id and company_id=p_company;
 if not found then raise exception 'Associazione non eseguita.'; end if;
end $$;
revoke all on function public.paghe_associa_archivio(uuid,uuid,uuid) from public,anon;
grant execute on function public.paghe_associa_archivio(uuid,uuid,uuid) to authenticated;

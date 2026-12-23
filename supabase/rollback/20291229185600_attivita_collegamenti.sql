-- Ripristinare prima il client precedente. Conservare i riferimenti senza consentire nuove scritture non validate.
begin;
drop function if exists public.attivita_sposta(uuid,uuid,uuid,uuid,timestamptz);
drop trigger if exists task_links_guard on public.tasks;
drop function if exists public.task_links_guard();
drop function if exists public.attivita_collegamenti(uuid,text,uuid,text);
drop index if exists public.tasks_linked_docs_idx;
alter table public.tasks rename column linked_documents to linked_documents_backup_20291228;
commit;

-- Nessuna policy di accesso per i client. Solo link temporanei rilasciati dal connettore.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('mcp-pdf-chat','mcp-pdf-chat',false,20971520,array['application/pdf'])
on conflict (id) do update set public=false;

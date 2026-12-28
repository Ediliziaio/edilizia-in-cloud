-- Spazio riservato dei video delle guide. Nessuna regola su storage.objects di proposito:
-- dal browser non si legge niente; l'indirizzo a tempo lo rilascia la funzione video-guida
-- a chi è entrato nel gestionale, e i file li carica solo il service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('video-guide', 'video-guide', false, 209715200, array['video/mp4'])
on conflict (id) do nothing;

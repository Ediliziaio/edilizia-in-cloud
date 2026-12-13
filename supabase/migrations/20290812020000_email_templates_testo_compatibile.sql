-- The marketing editor and the conversation editor share the same company templates.
-- Preserve HTML templates and existing RLS; add the plain-text contract used by email.
set local lock_timeout='3s';
alter table public.email_templates add column if not exists category text not null default 'generale';
alter table public.email_templates add column if not exists body_text text not null default '';
alter table public.email_templates alter column created_by set default auth.uid();

create or replace function public.email_template_testo_da_html(p_html text)
returns text language sql immutable strict security invoker set search_path=public,pg_temp as $$
 select btrim(replace(replace(replace(replace(replace(
 regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(p_html,
 '(?i)<(p|div)[^>]*>\s*<br\s*/?>\s*</\1>','<br/>','g'),
 '(?is)<(script|style)[^>]*>.*?</\1>','','g'),
 '(?i)<br\s*/?>',E'\n','g'),
 '(?i)</(p|div|h[1-6]|li)>',E'\n','g'),'<[^>]*>','','g'),
 '&lt;','<'),'&gt;','>'),'&quot;','"'),'&nbsp;',' '),'&amp;','&'),E'\n\r');
$$;
revoke all on function public.email_template_testo_da_html(text) from public,anon;
grant execute on function public.email_template_testo_da_html(text) to authenticated;

-- Do not rewrite the original HTML or the builder's JSON while backfilling text.
update public.email_templates set body_text=public.email_template_testo_da_html(html_content)
where body_text='' and html_content<>'';

create or replace function public.email_template_sincronizza_testo() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if (tg_op='INSERT' and new.body_text<>'') or
    (tg_op='UPDATE' and new.body_text is distinct from old.body_text) then
  new.html_content:='<p>'||replace(replace(replace(replace(new.body_text,'&','&amp;'),'<','&lt;'),'>','&gt;'),E'\n','<br/>')||'</p>';
  new.json_content:=null;
  new.type:='html';
 elsif tg_op='INSERT' or new.html_content is distinct from old.html_content then
  new.body_text:=public.email_template_testo_da_html(new.html_content);
 end if;
 return new;
end;$$;
revoke all on function public.email_template_sincronizza_testo() from public,anon,authenticated;
drop trigger if exists email_template_sincronizza_testo on public.email_templates;
create trigger email_template_sincronizza_testo before insert or update of body_text,html_content on public.email_templates
for each row execute function public.email_template_sincronizza_testo();
notify pgrst,'reload schema';

-- Difetto 59 delle guide: «Crea e approva» sulle ferie mandava in campanella, a chi le aveva appena
-- create e approvate, la richiesta da decidere. Chi crea una richiesta per un altro non riceve l'avviso.
-- IN ATTESA del sì di Florin: poi si applica con apply_migration, si sposta in supabase/migrations con la
-- versione registrata e si riallinea il registro. Se il testo della funzione non è quello atteso si ferma.
set local lock_timeout = '3s';
DO $migrazione$
declare
  m record; v_def text; v_trovati integer;
begin
  v_def := pg_get_functiondef('public.notify_hr_richiesta()'::regprocedure);
  if position('is distinct from auth.uid()' in v_def) > 0 then return; end if;
  for m in select * from (values
    ('AND (v_user_id IS NULL OR ur.user_id <> v_user_id);',
     'AND (v_user_id IS NULL OR ur.user_id <> v_user_id)
      AND ur.user_id is distinct from auth.uid();'),
    ('WHERE NOT EXISTS (SELECT 1 FROM user_roles a WHERE a.user_id = resp.uid AND a.role = ''company_admin'');',
     'WHERE resp.uid is distinct from auth.uid()
      AND NOT EXISTS (SELECT 1 FROM user_roles a WHERE a.user_id = resp.uid AND a.role = ''company_admin'');')
  ) as x(vecchio, nuovo) loop
    v_trovati := (length(v_def) - length(replace(v_def, m.vecchio, ''))) / length(m.vecchio);
    if v_trovati <> 1 then
      raise exception 'notify_hr_richiesta diversa da quella attesa (% trovati): %', v_trovati, m.vecchio;
    end if;
    v_def := replace(v_def, m.vecchio, m.nuovo);
  end loop;
  execute v_def;
end $migrazione$;

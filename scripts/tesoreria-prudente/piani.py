"""Profilo delle quattro RPC sul seed non confermato. Nessun contatto esterno."""
from pathlib import Path
import re
import subprocess
import sys
from scenari import auth, work


def profila(container):
    if not __debug__ or not re.fullmatch('eic-history-[a-f0-9]{10}', container):
        sys.exit('Richiesto container del replay')
    if subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NetworkMode}}',container],
                               text=True).strip() != 'none':
        sys.exit('Rete non isolata')
    src = Path(__file__).with_name('integrale.sql').read_text()
    seed, separatore, _ = src.partition('savepoint con_nome;')
    if not separatore or 'set local session_replication_role=origin;' not in seed:
        sys.exit('Controllare fixture')
    base = ['docker','exec','-i',container,'psql','-XAtq','-U','supabase_admin',
            '-d','postgres','-v','ON_ERROR_STOP=1']
    check = "show cron.launch_active_jobs;select (select count(*) from auth.users)+(select count(*) from public.bank_transactions);"
    if subprocess.check_output(base,input=check,text=True).strip() != 'off\n0':
        sys.exit('Serve un laboratorio vuoto senza cron')
    params = """
    load 'auto_explain';
    set local auto_explain.log_level='notice';
    set local auto_explain.log_analyze=on;
    set local auto_explain.log_timing=off;
    set local auto_explain.log_buffers=on;
    set local auto_explain.log_nested_statements=on;
    set local auto_explain.log_min_duration=0;
    """
    script = "set eic.banca_fixture='isolata';\n"+seed+params+auth
    for i, query in enumerate(work):
        script += f"\n\\echo RPC-{i}\n{query}\n"
    subprocess.run(base,input=script+'rollback;',text=True,check=True,timeout=600)
    if subprocess.check_output(base,input=check,text=True).strip() != 'off\n0':
        sys.exit('Rollback incompleto')


if __name__ == '__main__':
    profila(sys.argv[1])

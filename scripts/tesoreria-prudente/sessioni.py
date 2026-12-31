"""Cronometra separatamente l'avvio di psql e il lavoro di PostgreSQL."""
import concurrent.futures as cf
import re
import selectors
import statistics
import subprocess
import threading
import time


def misura(container, database, auth, jobs, *, annulla=False):
    if not __debug__ or not re.fullmatch('eic-history-[a-f0-9]{10}', container):
        raise ValueError('Richiesto container del replay')
    if database not in ('postgres', 'eic_prima', 'eic_dopo'):
        raise ValueError('Database di prova non valido')
    barrier = threading.Barrier(len(jobs))
    command = ['docker', 'exec', '-i', container, 'psql', '-XAtq', '-U',
               'supabase_admin', '-d', database, '-v', 'ON_ERROR_STOP=1']
    started = time.monotonic()

    def run(index, query):
        ready = f"set application_name='eic_prova_{index}';select 'pronto';\n"
        with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE) as proc:
            try:
                proc.stdin.write(ready.encode())
                proc.stdin.flush()
                with selectors.DefaultSelector() as selector:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    if not selector.select(timeout=120) or proc.stdout.readline().strip() != b'pronto':
                        raise RuntimeError('Sessione non pronta')
                elapsed = time.monotonic() - started
                barrier.wait(timeout=125)
                body = f"""begin; set local statement_timeout='60s';{auth}
                select extract(epoch from clock_timestamp());
                {query}
                select extract(epoch from clock_timestamp());{'rollback' if annulla else 'commit'};
                """
                out, err = proc.communicate(body.encode(), timeout=180)
                if proc.returncode:
                    raise RuntimeError(err.decode()[:500])
                a, value, b = out.decode().strip().splitlines()
                return float(a), value, float(b), elapsed
            except BaseException:
                barrier.abort()
                proc.kill()
                proc.wait()
                raise

    with cf.ThreadPoolExecutor(len(jobs)) as pool:
        out = list(pool.map(run, range(len(jobs)), jobs))
    durations = [round(1000*(b-a), 2) for a, _, b, _ in out]
    overlap = max(sum(a <= t <= b for a, _, b, _ in out) for t, *_ in out)
    print('sessioni', len(out), 'simultanee', overlap,
          'avvio Docker/psql ms', round(max(x[3] for x in out)*1000, 2),
          'SQL ms mediana/max', round(statistics.median(durations), 2), max(durations), flush=True)
    for query in dict.fromkeys(jobs):
        label = re.search(r'public\.(\w+)', query)
        print(label.group(1) if label else 'operazione',
              [ms for q, ms in zip(jobs, durations) if q == query], flush=True)
    if overlap < 2:
        raise RuntimeError('Manca sovrapposizione delle richieste')
    return [v for _, v, _, _ in out]

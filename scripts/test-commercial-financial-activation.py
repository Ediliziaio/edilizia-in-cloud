#!/usr/bin/env python3
"""Run unmodified full history/platform foundations plus real Arcore activation contracts.
Own wrapper only: all source migrations and production helpers remain untouched.
All containers use network none; fixtures are synthetic and rolled back.
"""
from pathlib import Path
import hashlib,json,os,subprocess,sys
ROOT=Path(__file__).resolve().parents[1]
CANONICAL=ROOT/'scripts/test-migration-history.py'
FIXTURE=ROOT/'scripts/fixtures/commercial-financial-activation.sql'
if subprocess.run(['docker','info','--format','{{.ServerVersion}}'],text=True,capture_output=True).returncode:
 print(json.dumps({'ok':False,'stage':'docker_preflight','reason':'local_daemon_unavailable','production':False}),flush=True)
 raise SystemExit(2)
source=CANONICAL.read_text()
anchor="        stage = 'post_replay_guards'"
if source.count(anchor)!=1:
 raise SystemExit('Canonical replay hook changed; review wrapper before running')
hook="""        stage = 'post_replay_arcore_real_activation'
        try:
            sql(Path(ARCORE_ACTIVATION_FIXTURE).read_text())
        except subprocess.CalledProcessError as exc:
            import re as _re
            code = _re.search(r'EIC_ARCORE_[A-Z0-9_]+', exc.stderr or '')
            print(json.dumps({'ok':False,'stage':stage,'contract':code.group(0) if code else 'fixture_sql_failure','context_withheld':True}),flush=True)
            raise RuntimeError('Full-history Arcore activation contract failed; SQL context withheld') from None
        print(json.dumps({'ok':True,'stage':stage,'synthetic':True,'rolled_back':True}),flush=True)
"""
# Original __file__ preserves canonical ROOT and official platform extraction.
sys.path.insert(0,str(ROOT/'scripts'));os.chdir(ROOT)
print(json.dumps({'runner':'canonical full-history + Arcore contract','canonical_sha256':hashlib.sha256(source.encode()).hexdigest(),'fixture_sha256':hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),'production':False}),flush=True)
exec(compile(source.replace(anchor,hook+anchor),str(CANONICAL),'exec'),{'__file__':str(CANONICAL),'__name__':'__main__','ARCORE_ACTIVATION_FIXTURE':str(FIXTURE)})

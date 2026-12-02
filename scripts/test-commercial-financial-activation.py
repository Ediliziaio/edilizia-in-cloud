#!/usr/bin/env python3
"""Run unmodified full history/platform foundations plus real Arcore activation contracts.
Own wrapper only: all source migrations and production helpers remain untouched.
All containers use network none; fixtures are synthetic and rolled back.
"""
from pathlib import Path
import hashlib,json,os,re,subprocess,sys
ROOT=Path(__file__).resolve().parents[1]
CANONICAL=ROOT/'scripts/test-migration-history.py'
FIXTURE=ROOT/'scripts/fixtures/commercial-financial-activation.sql'
if subprocess.run(['docker','info','--format','{{.ServerVersion}}'],text=True,capture_output=True).returncode:
 print(json.dumps({'ok':False,'stage':'docker_preflight','reason':'local_daemon_unavailable','production':False}),flush=True)
 raise SystemExit(2)
def arcore_diagnostics(stderr):
 # Only controlled contract codes and catalog identifiers, never SQL/context.
 for line in stderr.splitlines():
  if not re.search(r'(?:^|\s)ERROR:\s',line):continue
  code=re.search(r'\b(EIC_FINANCIAL_[A-Z_]+)\b(?:\s+((?:public|private)\.[a-z_][a-z_0-9]*))?',line)
  if code:return {'financial_contract':code[1],**({'function':code[2]} if code[2] else {})}
  for phrase in ('Unreviewed reader body drift','Reader boundary missing','Reader replacement hash mismatch','Reviewed mutator source changed','Reviewed native guard source changed','cannot change return type','permission denied','does not exist'):
   if phrase in line:return {'financial_error_class':phrase}
 return {}
source=CANONICAL.read_text()
diagnostic_anchor='\n            metadata.update(extension_metadata())'
if source.count(diagnostic_anchor)!=1:raise SystemExit('Canonical diagnostic hook changed')
source=source.replace(diagnostic_anchor,diagnostic_anchor+'\n            metadata.update(arcore_diagnostics(result.stderr))')
anchor="        stage = 'post_replay_guards'"
if source.count(anchor)!=1:
 raise SystemExit('Canonical replay hook changed; review wrapper before running')
hook="""        stage = 'post_replay_arcore_real_activation'
        try:
            sql(Path(ARCORE_ACTIVATION_FIXTURE).read_text())
        except subprocess.CalledProcessError as exc:
            import re as _re
            code = _re.search(r'EIC_ARCORE_[A-Z0-9_]+', exc.stderr or '')
            print(json.dumps({'ok':False,'stage':stage,'contract':code.group(0) if code else 'fixture_sql_failure','context_withheld':True,**arcore_diagnostics(exc.stderr or '')}),flush=True)
            raise RuntimeError('Full-history Arcore activation contract failed; SQL context withheld') from None
        print(json.dumps({'ok':True,'stage':stage,'synthetic':True,'rolled_back':True}),flush=True)
"""
# Original __file__ preserves canonical ROOT and official platform extraction.
sys.path.insert(0,str(ROOT/'scripts'));os.chdir(ROOT)
print(json.dumps({'runner':'canonical full-history + Arcore contract','canonical_sha256':hashlib.sha256(source.encode()).hexdigest(),'fixture_sha256':hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),'production':False}),flush=True)
exec(compile(source.replace(anchor,hook+anchor),str(CANONICAL),'exec'),{'__file__':str(CANONICAL),'__name__':'__main__','ARCORE_ACTIVATION_FIXTURE':str(FIXTURE),'arcore_diagnostics':arcore_diagnostics})

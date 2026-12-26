"""Transaction isolation for disposable SQL acceptance fixtures."""
import re

def assert_rollback_fixture(body):
 """Validate top-level transaction boundaries without interpreting PL/pgSQL."""
 visible=[];i=0
 while i<len(body):
  if body.startswith('--',i):
   end=body.find('\n',i+2);i=len(body)if end<0 else end+1;visible.append(' ');continue
  if body.startswith('/*',i):
   depth=1;i+=2
   while i<len(body)and depth:
    if body.startswith('/*',i):depth+=1;i+=2
    elif body.startswith('*/',i):depth-=1;i+=2
    else:i+=1
   if depth:raise ValueError('Unclosed fixture comment')
   visible.append(' ');continue
  if body[i]in("'",'"'):
   quote=body[i];i+=1;closed=False
   while i<len(body):
    if body[i]=='\\'and quote=="'":i+=2;continue
    if body[i]==quote:
     if i+1<len(body)and body[i+1]==quote:i+=2;continue
     i+=1;closed=True;break
    i+=1
   if not closed:raise ValueError('Unclosed fixture literal')
   visible.append(' VALUE ');continue
  dollar=re.match(r'\$(?:[a-zA-Z_][a-zA-Z_0-9]*)?\$',body[i:])if body[i]=='$'else None
  if dollar:
   end=body.find(dollar[0],i+len(dollar[0]))
   if end<0:raise ValueError('Unclosed fixture block')
   i=end+len(dollar[0]);visible.append(' BLOCK ');continue
  if body[i]=='\\':raise ValueError('Fixture psql command is not isolated')
  visible.append(body[i]);i+=1
 statements=[' '.join(part.upper().split())for part in ''.join(visible).split(';')if part.strip()]
 if len(statements)<2 or statements[0]!='BEGIN'or statements[-1]!='ROLLBACK':raise ValueError('Fixture needs explicit BEGIN/ROLLBACK')
 for statement in statements[1:-1]:
  if re.match(r'^(?:COMMIT|END|ABORT|BEGIN)\b|^(?:START|PREPARE) TRANSACTION\b',statement):raise ValueError('Fixture transaction escape')
  if statement.startswith('ROLLBACK')and not re.match(r'^ROLLBACK TO\b',statement):raise ValueError('Fixture early rollback')

def run_rollback_fixtures(fixtures, execute):
 """Validate all inputs, run every fresh transaction, fail for any failed case."""
 prepared=list(fixtures)
 if not prepared:raise ValueError('Fixture list is empty')
 for name,body in prepared:
  try:assert_rollback_fixture(body)
  except ValueError:raise ValueError('Fixture transaction isolation not proven: '+name)from None
 failures=0
 for name,body in prepared:
  if execute(name,body):failures+=1
 if failures:raise RuntimeError('Application contracts failed: '+str(failures)+' of '+str(len(prepared))+' fixtures')

from pathlib import Path
import tempfile,subprocess
root=Path(__file__).resolve().parent
schema=root.parents[1]/'src/test/fixtures/fatturapa-1.2.2'
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'schema.xsd'
 p.write_text(next(schema.glob('Schema*.xsd')).read_text().replace('http://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd',(schema/'xmldsig-core-schema.xsd').as_uri()))
 subprocess.run(['xmllint','--nonet','--noout','--schema',str(p),*map(str,sorted(root.glob('TD1[789].xml')))],check=True)

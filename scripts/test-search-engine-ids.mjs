import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createSearchDatabase} from './search-engine-fixture.mjs';
import {exerciseIdsMatrix} from './search-engine-ids-matrix.mjs';
const db=await createSearchDatabase({performancePatch:true});
try{
 const report=await exerciseIdsMatrix(db);
 const sql=await readFile(new URL('../supabase/search-engine/ids-performance.sql',import.meta.url),'utf8');
 Object.assign(report,{environment:'PGlite synthetic RLS matrix, IDs versus full legacy response',performancePatchSha256:createHash('sha256').update(sql).digest('hex')});
 await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});await writeFile(new URL('../output/search-engine/ids-test-report.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await db.close();}

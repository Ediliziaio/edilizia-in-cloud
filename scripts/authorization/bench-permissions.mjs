import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import vm from 'node:vm';
import ts from 'typescript';

function compile(path, source) {
  const tree = ts.createSourceFile(path,readFileSync(path,"utf8"),ts.ScriptTarget.Latest,true);
  const items = tree.statements.filter(n=> (ts.isFunctionDeclaration(n) && source.includes(n.name?.text))
    || (ts.isVariableStatement(n) && source.includes(n.declarationList.declarations[0].name.getText(tree))));
  const js = ts.transpileModule(items.map(n=>n.getText(tree).replace(/^export /,"")).join("\n"),
    {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  return vm.runInNewContext(js+"\n({"+source.join(",")+"})",{}, {timeout:1000});
}
const {cachedStaffRow,mapDbRowToPermissions} = compile("src/hooks/usePermissions.ts",
  ["mapDbRowToPermissions","readActionMetadata","senzaScritture","cachedStaffRow","staffRows"]);
const {sharePermissionWatch} = compile("src/lib/authorization/sharedPermissionWatch.ts",["sharePermissionWatch","watches"]);
const rows = JSON.parse(readFileSync("src/test/fixtures/authorization-current-snapshots-20261205.json","utf8")).cases;
const repeats=25;
function bench(f){
  const times=[];
  for(let n=0;n<26;n++){
    const inputs=rows.map(r=>({...r.permissions}));
    const start=performance.now();
    for(const row of inputs) for(let j=0;j<repeats;j++) f(row);
    if(n) times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);
  return {median:times[12],p95:times[23]};
}
const cache={};
let opened=0,closed=0;
const releases=Array.from({length:repeats},()=>sharePermissionWatch(cache,"user","tenant",()=>{opened++;return ()=>{closed++}}));
releases.forEach(fn=>fn());
if (opened!==1 || closed!==1) throw Error("Lifecycle");
console.log(JSON.stringify({runs:25,shapes:rows.length,repeats,uncached:bench(mapDbRowToPermissions),cached:bench(cachedStaffRow),opened,closed}));

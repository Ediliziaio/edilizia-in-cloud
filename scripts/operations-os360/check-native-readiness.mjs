import {execFileSync}from'node:child_process';
import {writeFileSync}from'node:fs';
import {nativeReadinessSql,nativeHistorySql,evaluateNativeReadiness}from'../../dev/operations-os360-local/native-readiness.mjs';
const name=process.argv[2];if(!/^eic-history-[a-f0-9]{10}$/.test(name??''))throw new Error('Use an explicitly named isolated eic-history fixture');
const docker=args=>execFileSync('docker',['--context','colima',...args],{encoding:'utf8',maxBuffer:2e6});
const [info]=JSON.parse(docker(['inspect',name]));if(info.HostConfig.NetworkMode!=='none'||!info.State.Running)throw new Error('A running networkless fixture is required');
const sql=q=>docker(['exec','-i',name,'psql','-X','-U','supabase_admin','-d','postgres','-Atqc',q]);
const metadata=JSON.parse(sql(nativeReadinessSql));const history=metadata.migration_history?JSON.parse(sql('SELECT row_to_json(x)FROM('+nativeHistorySql+')x')):null;const result=evaluateNativeReadiness(metadata,history);
writeFileSync('work/operations-os360/backend-native-next/native-readiness.json',JSON.stringify({...result,metadata,actual_history:history},null,2));console.log(JSON.stringify(result));if(!result.metadata_ready)process.exitCode=1;

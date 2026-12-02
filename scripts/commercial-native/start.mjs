import {pathToFileURL} from 'node:url';
const {default:EmbeddedPostgres}=await import(pathToFileURL(process.cwd()+'/work/commercial-access/postgres-tool/node_modules/embedded-postgres/dist/index.js').href);
import {mkdir,writeFile} from 'node:fs/promises';import{resolve}from'node:path';import{existsSync}from'node:fs';
const dir=resolve('work/commercial-access/native-pg');await mkdir(dir,{recursive:true,mode:0o700});
const pg=new EmbeddedPostgres({databaseDir:resolve(dir,'data'),user:'postgres',password:'isolated-fixture-only',port:6545,persistent:true,createPostgresUser:false,postgresFlags:['-h','127.0.0.1','-c','unix_socket_directories=','-c','max_connections=40','-c','shared_buffers=32MB','-c','fsync=off'],onLog:console.log,onError:console.error});
if(!existsSync(resolve(dir,'data/PG_VERSION')))await pg.initialise();await pg.start();const client=pg.getPgClient('postgres','127.0.0.1');await client.connect();const r=await client.query('select version()');console.log(JSON.stringify({port:6545,bind:'127.0.0.1',version:r.rows[0].version,fixtureOnly:true}));await client.end();await writeFile(resolve(dir,'runtime.json'),JSON.stringify({pid:process.pid,port:6545,fixtureOnly:true},null,2),{mode:0o600});
let closing=false;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await pg.stop();process.exit(0)});await new Promise(()=>{});

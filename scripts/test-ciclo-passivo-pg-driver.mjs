/** Driver PostgreSQL wire locale per QA: bind parametrizzati, sessioni reali, nessuna dipendenza npm. */
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { mkdirSync, chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const int = n => { const b=Buffer.alloc(4);b.writeInt32BE(n);return b; };
const short = n => { const b=Buffer.alloc(2);b.writeInt16BE(n);return b; };
const z = s => Buffer.from(`${s}\0`);
const message = (type,b) => Buffer.concat([Buffer.from(type),int(b.length+4),b]);
const arrayValue = a => `{${a.map(v=>Array.isArray(v)?arrayValue(v):v===null?'NULL':`"${String(v).replaceAll('\\','\\\\').replaceAll('"','\\"')}"`).join(',')}}`;
const value = v => Array.isArray(v)?arrayValue(v):typeof v==='object'&&v!==null?JSON.stringify(v):String(v);
const decoded = (s,oid) => s===null?null:[16].includes(oid)?s==='t':[21,23,26].includes(oid)?Number(s):[114,3802].includes(oid)?JSON.parse(s):s;

export class NativePg {
  constructor({socket,port,database='postgres',user='qa'}) {
    if(!socket.startsWith('/tmp/eic-pg-'))throw new Error('Solo socket privati del cluster QA');
    this.socket=net.createConnection({path:join(socket,`.s.PGSQL.${port}`)});
    this.buffer=Buffer.alloc(0);this.queue=Promise.resolve();this.active=null;
    this.ready=new Promise((yes,no)=>{this.startup={yes,no};});
    this.socket.on('error',e=>{this.startup?.no(e);this.active?.no(e);});
    this.socket.on('data',data=>this.consume(data));
    this.socket.on('connect',()=>{
      const b=Buffer.concat([int(196608),z('user'),z(user),z('database'),z(database),z('client_encoding'),z('UTF8'),Buffer.from([0])]);
      this.socket.write(Buffer.concat([int(b.length+4),b]));
    });
  }
  consume(data) {
    this.buffer=Buffer.concat([this.buffer,data]);
    while(this.buffer.length>=5){
      const type=String.fromCharCode(this.buffer[0]),length=this.buffer.readInt32BE(1);
      if(this.buffer.length<length+1)return;
      const b=this.buffer.subarray(5,length+1);this.buffer=this.buffer.subarray(length+1);
      if(type==='R'&&b.readInt32BE(0)!==0){const e=new Error('Autenticazione inattesa: il driver accetta solo cluster QA trust locale');this.startup?.no(e);this.socket.destroy();return;}
      if(type==='E'){
        const fields={};let p=0;
        while(p<b.length&&b[p]){const k=String.fromCharCode(b[p++]),end=b.indexOf(0,p);fields[k]=b.toString('utf8',p,end);p=end+1;}
        const e=Object.assign(new Error(fields.M),{code:fields.C,detail:fields.D,where:fields.W});
        if(this.active)this.active.error=e;else this.startup?.no(e);
      }
      if(type==='T'&&this.active){
        let p=2;this.active.fields=[];
        for(let i=0;i<b.readInt16BE(0);i++){const end=b.indexOf(0,p),name=b.toString('utf8',p,end);p=end+1;const oid=b.readInt32BE(p+6);p+=18;this.active.fields.push({name,oid});}
      }
      if(type==='D'&&this.active){
        let p=2;const row={};
        for(let i=0;i<b.readInt16BE(0);i++){const n=b.readInt32BE(p);p+=4;const s=n<0?null:b.toString('utf8',p,p+n);if(n>=0)p+=n;const f=this.active.fields[i];row[f.name]=decoded(s,f.oid);}
        this.active.rows.push(row);
      }
      if(type==='Z'){
        this.status=String.fromCharCode(b[0]);
        if(this.startup){this.startup.yes();this.startup=null;}
        else if(this.active){const a=this.active;this.active=null;a.error?a.no(a.error):a.yes({rows:a.rows});}
      }
    }
  }
  request(sql,params,simple=false){
    const operation=async()=>{
      await this.ready;
      return new Promise((yes,no)=>{
        this.active={yes,no,rows:[],fields:[]};
        if(simple){this.socket.write(message('Q',z(sql)));return;}
        const values=params.map(v=>v==null?int(-1):(()=>{const b=Buffer.from(value(v));return Buffer.concat([int(b.length),b]);})());
        this.socket.write(Buffer.concat([
          message('P',Buffer.concat([z(''),z(sql),short(0)])),
          message('B',Buffer.concat([z(''),z(''),short(0),short(params.length),...values,short(0)])),
          message('D',Buffer.concat([Buffer.from('P'),z('')])),
          message('E',Buffer.concat([z(''),int(0)])),message('S',Buffer.alloc(0)),
        ]));
      });
    };
    const pending=this.queue.then(operation);this.queue=pending.catch(()=>{});return pending;
  }
  query(sql,params=[]){return this.request(sql,params);}
  exec(sql){return this.request(sql,[],true);}
  async close(){await this.queue;this.socket.end(message('X',Buffer.alloc(0)));}
  async abort(){await this.queue;await new Promise(yes=>{this.socket.once('close',yes);this.socket.destroy();});}
}

export function startQaCluster(root=process.env.EIC_QA_CLUSTER_ROOT||process.cwd()) {
  const bin=process.env.EIC_QA_PG_BIN || '/opt/homebrew/opt/postgresql@17/bin';
  const run=`${Date.now()}-${process.pid}`,folder=resolve(root,'.tmp',`ciclo-passivo-pg-${run}`),data=join(folder,'data');
  const socket=`/tmp/eic-pg-${run}`,port=56500+(process.pid%1000);
  mkdirSync(folder,{recursive:true,mode:0o700});chmodSync(folder,0o700);mkdirSync(socket,{mode:0o700});chmodSync(socket,0o700);
  const runCommand=(command,args)=>{const r=spawnSync(join(bin,command),args,{encoding:'utf8',timeout:30000});if(r.status!==0)throw new Error(`${command}: ${r.stderr||r.stdout||r.error}`);return r.stdout;};
  try{
    runCommand('initdb',['-D',data,'--auth-local=trust','--auth-host=reject','--username=qa','--no-locale','--encoding=UTF8','--set=dynamic_shared_memory_type=mmap','--set=shared_memory_type=mmap']);
    runCommand('pg_ctl',['-D',data,'-l',join(folder,'postgres.log'),'-o',`-k ${socket} -p ${port} -h 127.0.0.1`,'-w','start']);
  }catch(e){try{runCommand('pg_ctl',['-D',data,'-m','fast','-w','stop']);}catch{}rmSync(socket,{recursive:true,force:true});throw e;}
  const info={folder,data,socket,port,user:'qa',database:'postgres'};
  writeFileSync(join(folder,'cluster.json'),JSON.stringify({...info,isolated:true,productionAccess:false},null,2),{mode:0o600});
  return {...info,connect:database=>new NativePg({...info,database:database??'postgres'}),stop(){runCommand('pg_ctl',['-D',data,'-m','fast','-w','stop']);rmSync(socket,{recursive:true,force:true});},log(){return readFileSync(join(folder,'postgres.log'),'utf8');}};
}

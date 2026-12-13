import { createServer } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { chromium, webkit, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd(), output=process.argv[2]||'/private/tmp/admin-owner-browser';
await mkdir(output,{recursive:true});
const stub=`
export const useAuth=()=>({user:{id:'me'},profile:{first_name:'Anna'}});
export const qa={owner:null,writes:[],completed:false};window.qa=qa;
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const supabase={rpc:async(name,args)=>{qa.writes.push({name,args});qa.owner={owner_id:args.p_owner_id,revision:args.p_revision+1};return {data:qa.owner.revision,error:null};},from:table=>{let update=null;const q={select:()=>q,eq:()=>q,in:()=>q,order:()=>q,range:()=>q,update:value=>{update=value;return q;},maybeSingle:async()=>{if(update){qa.writes.push({table,update});qa.completed=true;return {data:{id:'task'},error:null};}return {data:qa.owner,error:null};},then:(resolve,reject)=>Promise.resolve({data:table==='user_roles'?[{user_id:'me'}]:table==='profiles'?[{id:'me',first_name:'Anna',last_name:'Rossi'}]:table==='companies'?[{id:'company',name:'Cliente sintetico'}]:table==='cs_tasks'&&!qa.completed?[{id:'task',title:'Richiamare il cliente',status:'open',assigned_to:'me',company_id:'company',due_date:today}]:[],error:null}).then(resolve,reject)};return q;}};
`;
const entry=`import React from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{MemoryRouter}from'react-router-dom';import{ClientOwner}from'@/components/admin/company/ClientOwner';import{TodayTasks}from'@/components/admin/tasks/TodayTasks';import'@/index.css';createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><main className="mx-auto max-w-5xl space-y-6 p-8"><h1 className="text-2xl font-semibold">Oggi · prova isolata</h1><ClientOwner companyId="company"/><TodayTasks/></main></MemoryRouter></QueryClientProvider>);`;
const server=await createServer({configFile:false,root,plugins:[react(),{name:'isolated-admin',resolveId(id){if(id==='\0stub')return id;if(id==='/__qa.tsx')return '\0entry.tsx';},load(id){if(id==='\0stub')return stub;if(id==='\0entry.tsx')return entry;},configureServer(server){server.middlewares.use((req,res,next)=>{if(req.url==='/qa'){res.setHeader('content-type','text/html');server.transformIndexHtml('/qa','<div id="root"></div><script type="module" src="/__qa.tsx"></script>').then(html=>res.end(html));}else next();});}}],resolve:{alias:[...['@/integrations/supabase/client','@/contexts/AuthContext'].map(find=>({find,replacement:'\0stub'})),{find:'@',replacement:path.join(root,'src')}]},server:{host:'127.0.0.1',port:0}});
await server.listen();const port=server.httpServer.address().port;
const engine=process.env.ADMIN_QA_BROWSER||'chromium';const browser=await ({chromium,webkit}[engine]).launch();const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
try{
await page.goto('http://127.0.0.1:'+port+'/qa',{waitUntil:'domcontentloaded',timeout:90000});
await expect(page.getByText('Richiamare il cliente',{exact:true})).toBeVisible({timeout:30000});await page.screenshot({path:path.join(output,engine+'-oggi.png'),fullPage:true});
const owner=page.getByLabel('Responsabile stabile del cliente');await owner.selectOption('me');await page.getByText('Salva responsabile').click();await expect(owner).toHaveValue('me');await expect(page.getByText('Salva responsabile')).toBeDisabled();
await page.getByRole('button',{name:'Completa Richiamare il cliente'}).click();await expect(page.getByText('Richiamare il cliente',{exact:true})).toHaveCount(0);
await page.getByText('Tutto il team',{exact:true}).click();await expect(page.getByText('Tutto il team',{exact:true})).toHaveAttribute('aria-pressed','true');
const writes=await page.evaluate(()=>window.qa.writes);if(writes.length!==2)throw Error('Unexpected writes '+JSON.stringify(writes));if(errors.length)throw Error(errors.join('\n'));
await page.screenshot({path:path.join(output,engine+'.png'),fullPage:true});await writeFile(path.join(output,engine+'.json'),JSON.stringify({engine,checks:['owner explicit save and revision','today completion and cache refresh','team filter','no external network'],syntheticWrites:writes.length,errors},null,2));
console.log(engine+' owner/today PASS');
}catch(error){console.error(errors);await page.screenshot({path:path.join(output,engine+'-failure.png')});throw error;}finally{await browser.close();await server.close();}

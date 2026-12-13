import { existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { spawn } from "node:child_process";

export const origin="https://demo2.invalid";
export async function reteLocale(page,name,report=console.log) {
  if (!/^eic-scheda-[a-f0-9]{32}$/.test(name)) throw Error("Laboratorio non valido");
  const root=resolve(process.env.EIC_DIST_CLONE || "dist");
  await page.routeWebSocket("**/*",ws=>ws.close());
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    if(url.origin!==origin) return route.abort();
    if(path.startsWith("/functions/v1/")) return route.fulfill({status:503,json:{message:"Servizio assente nel laboratorio"}});
    const auth=path.startsWith("/auth/v1/");
    if(!auth&&!path.startsWith("/rest/v1/")){
      const file=resolve(root,"."+path);
      if(!file.startsWith(root+"/"))return route.abort();
      return route.fulfill({path:existsSync(file)&&extname(file)?file:resolve(root,"index.html")});
    }
    const endpoint=path.slice(8);
    const headers=Object.entries(req.headers()).filter(([k,v])=>v!=="Bearer demo2-local-only"&&["authorization","content-type","prefer","range","accept","x-azienda-scheda"].includes(k));
    const head=req.method()==="HEAD";
    const config=headers.map(([k,v])=>"header = "+JSON.stringify(k+": "+v)).join("\n")+"\n"
      +(req.postData()?"data-binary = "+JSON.stringify(req.postData())+"\n":"");
    const child=spawn("docker",["exec","-i",name,"curl","-sS","--max-time","15",...(head?["-I"]:["-X",req.method()]),
      "-w","\n%{http_code}","-K","-","http://127.0.0.1:"+(auth?9999:3000)+endpoint+url.search]);
    child.stdin.end(config);
    let raw="";
    child.stdout.setEncoding("utf8");
    for await (const chunk of child.stdout) raw+=chunk;
    const cut=raw.lastIndexOf("\n"),status=Number(raw.slice(cut+1)),body=raw.slice(0,cut);
    if(!status)return route.abort();

    if(head){
      const range=body.match(/^content-range: *([^\r\n]+)/im)?.[1];
      return route.fulfill({status,headers:range?{"content-range":range}:{}});
    }
    if(status>=400)report(status+" "+path+" "+(JSON.parse(body||'{}').code??""));
    if(auth||/warehouse_stock|prelievi_campo|campo_acquisti/.test(path))console.log("HTTP",path,status);
    return route.fulfill({status,body,contentType:"application/json"});
  });
}

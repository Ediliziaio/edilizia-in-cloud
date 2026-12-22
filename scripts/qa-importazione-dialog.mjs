import {build} from "esbuild";
import {chromium,webkit} from "@playwright/test";
import path from "node:path";
const js=(await build({stdin:{contents:`
import React from "react";
import {createRoot} from "react-dom/client";
import {ImportaVociDialog} from "./src/components/computo/ImportaVociDialog";
import {Dialog,DialogContent,DialogTitle} from "@/components/ui/dialog";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from "@/components/ui/dropdown-menu";
function App(){
 const [open,setOpen]=React.useState(true);
 const [selected,select]=React.useState(false);
 return open?<ImportaVociDialog open onOpenChange={setOpen} consentiAi={false} vociPresenti={0} onAggiungi={()=>{}}/>:
 <Dialog defaultOpen><DialogContent><DialogTitle>Prova</DialogTitle>
 <DropdownMenu><DropdownMenuTrigger>Menu</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={()=>select(true)}>Scegli</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
 {selected&&<p>Scelta registrata</p>}</DialogContent></Dialog>
}
createRoot(document.getElementById("app")).render(<App/>);`,loader:"tsx",resolveDir:process.cwd()},jsx:"automatic",loader:{".css":"empty"},define:{"import.meta.hot":"false","import.meta.env":"{}","process.env.NODE_ENV":'"production"'},plugins:[{name:"offline",setup(b){
 b.onResolve({filter:/integrations.*supabase.*client$|\/AuthContext$|\/useFileRiservati$/},()=>({path:"db",namespace:"offline"}));
 b.onLoad({filter:/.*/,namespace:"offline"},()=>({contents:'export const supabase={},useAuth=()=>({effectiveCompany:{id:"fake"},user:{id:"u"}}),useFileRiservati=()=>({})'}));
}}],alias:{"@":path.resolve("src")},bundle:true,write:false})).outputFiles[0].text;
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
 const p=await browser.newPage({serviceWorkers:"block"});
 p.setDefaultTimeout(5000);
 p.on("pageerror",e=>console.log(e.message));
 const url="http://127.0.0.1:49198/";
 await p.route("**/*",route=>route.request().url()===url?route.fulfill({contentType:"text/html",body:'<div id="app"></div>'}):route.abort());
 await p.goto(url);
 await p.addScriptTag({content:js});
 await p.locator('input[type=file]').setInputFiles({name:'prova.csv',mimeType:'text/csv',buffer:Buffer.from("N.;Descrizione;U.M.;Quantità;Prezzo;Importo\n1;OPERE MURARIE;;;;\n1.1;Intonaco civile;mq;10,00;24,00;240,00\n1.2;Tinteggiatura;mq;20,00;;\n1.3;Battiscopa;m;15,00;6,00;90,00")});
 const search=p.getByLabel("Cerca nelle voci");
 await search.click();
 await search.fill("Intonaco");
 await p.locator("textarea").first().click();
 await p.keyboard.press("Escape");
 await p.getByText("Continua revisione").click();
 if(await search.inputValue()!=="Intonaco") throw Error("Filtro perso");
 await p.keyboard.press("Escape");
 await p.getByText("Esci senza importare").click();
 await p.getByText("Menu",{exact:true}).click();
 await p.getByRole("menuitem").click();
 await p.getByText("Scelta registrata").waitFor();
 console.log(engine.name(),"OK");
 }finally{await browser.close()}
}

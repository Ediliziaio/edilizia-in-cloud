import { suggerimentoVista } from "@/lib/silvio/visteBrevi";
import {expect, it} from "vitest";
import {readFileSync} from "node:fs";
import {areaAssistita} from "@/lib/silvio/controlliPagina";
import {ordine, percorsoModulo, riferimenti} from "@/lib/silvio/percorsiModuli";
import {controlliPagina} from "@/lib/silvio/controlliPagina";
import inventario from "../../../scripts/silvio/pagine-tour";

function rotte() {
 return inventario.map(p=>p.path);
}

it("include le sottopagine e tutte le destinazioni assistite delle guide",()=>{
 const paths=new Set(rotte());
 const archivio=JSON.parse(readFileSync("public/guide/indice.json","utf8")) as {guide:{percorso:string}[]};
 const indirizzi=new Set(archivio.guide.map(g=>g.percorso.split(/[?#]/)[0]));
 expect([...indirizzi].filter(p=>areaAssistita(p)&&!paths.has(p))).toEqual([]);
 for(const path of ["/azienda/gare/nuova","/azienda/controllo-gestione/commesse","/admin/marketing/agenti-ai/:agentId","/admin/marketing/whatsapp/broadcast/nuovo"]){
   const voce=inventario.find(p=>p.path===path);
   expect(voce?.mod).toBeDefined();
   expect(voce?.base).toBeTruthy();
 }
 expect(inventario.find(p=>p.path==="/azienda/gare/fonti")?.mod).toBeUndefined();
});
it("ogni rotta interna abilitata ha un percorso e un obiettivo",()=>{
 const paths=rotte();
 const moduli=new Set(paths.map(p=>p.split("/").slice(1,3).join("/")));
 expect(new Set(paths.map(p=>p.split("/")[1])).size).toBe(10);
 expect(moduli.size).toBeGreaterThan(250);
 expect(paths.length).toBeGreaterThan(500);
 expect(paths.filter(path=>!percorsoModulo(path)?.obiettivo)).toEqual([]);
});
it("le destinazioni della barra laterale sono coperte anche con filtri",()=>{
 const nav=readFileSync("src/lib/sidebarConfig.ts","utf8");
 const urls=[...nav.matchAll(/url:\s*"(\/azienda[^"]*)"/g)].map(m=>new URL(m[1],"https://example.invalid"));
 expect(urls.length).toBeGreaterThan(30);
 expect(urls.filter(u=>areaAssistita(u.pathname)&&!percorsoModulo(u.pathname,u.search)).map(u=>u.pathname)).toEqual([]);
});
it("le viste della stessa pagina cambiano il compito senza riportare parametri privati",()=>{
 expect(percorsoModulo("/azienda/ordini","?tab=programmazione")?.vista).toBe("agenda");
 expect(percorsoModulo("/azienda/ordini","?tab=acquisto")?.titolo).toContain("Acquisti");
 expect(percorsoModulo("/azienda/clienti/nuovo")?.vista).toBe("modulo");
 expect(percorsoModulo("/azienda/documenti/fatture-ricevute")?.criterio).toContain("fornitore");
 expect(percorsoModulo("/agenzia/clienti/demo")?.titolo).toContain("Portafoglio");
 expect(JSON.stringify(percorsoModulo("/azienda/ordini/DATO","?tab=DATO"))).not.toContain("DATO");
});
it("il cursore indica il deposito e ignora campi privati e comandi di invio",()=>{
 const root=document.createElement("main");
 root.innerHTML='<h1>Privato</h1><input type="search"><button aria-label="Filtra per magazzino"></button><input data-private type="text"><form><button>Salva</button></form>';
 document.body.append(root);
 try{
  for(const el of [root, ...Array.from(root.querySelectorAll("*"))])el.getBoundingClientRect=()=>new DOMRect(0,0,50,24);
  const path="/azienda/magazzino", p=percorsoModulo(path)!;
  const passi=controlliPagina(p,ordine[p.vista],riferimenti(path));
  expect(passi.map(x=>x[2]?.tagName)).toEqual(["H1","BUTTON","INPUT"]);
  expect(passi[1][1]).toContain("deposito");
  expect(passi[2][1]).toContain("codice articolo");
 }finally{root.remove()}
});

it("per ogni rotta compone il tour nell’ordine previsto sui controlli di prova", () => {
  const paths = rotte();
  const root = document.createElement("main");
  root.innerHTML = `<h1>Privato</h1><input type="search" value="Privato"><select></select>
    <input type="date"><input type="number"><textarea></textarea><div role="tablist"></div>
    <div role="toolbar"></div><table><thead><tr><th>Privato</th></tr></thead></table>
    <form><button>Invia</button><input type="password"></form><input type="text" data-private>`;
  document.body.append(root);
  try {
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) el.getBoundingClientRect = () => new DOMRect(5,5,50,24);
    const viste = new Set<string>();
    for (const path of paths) {
      const p = percorsoModulo(path)!;
      viste.add(p.vista);
      const passi = controlliPagina(p, ordine[p.vista], riferimenti(path));
      expect(passi[0][1],path).toBe(p.obiettivo);
      expect(passi.length,path).toBeGreaterThan(3);
      expect(new Set(passi.map(x=>x[2])).size,path).toBe(passi.length);
      expect(passi.every(([, frase, el])=>el && !el.closest("form,[data-private]") && !frase.includes("Privato")),path).toBe(true);
    }
    console.info("Tour verificati su DOM di prova",paths.length,"rotte",new Set(paths.map(p=>p.split("/").slice(1,3).join("/"))).size,"moduli",viste.size,"tipi di vista");
    expect(viste.size).toBe(Object.keys(ordine).length);
  } finally { root.remove(); }
}, 60000);

it("verifica le destinazioni apribili dall’archivio delle guide",()=>{
  const archivio = JSON.parse(readFileSync("public/guide/indice.json","utf8")) as {guide:{percorso:string}[]};
  const paths = [...new Set(archivio.guide.map(g=>g.percorso).filter(p=>!p.includes(":") && areaAssistita(p.split("?")[0])))];
  const mancanti = paths.filter(p=>{ const u=new URL(p,"https://example.invalid");return !percorsoModulo(u.pathname,u.search);});
  console.info("Destinazioni delle guide",paths.length);
  expect(mancanti).toEqual([]);
});

it("spiega i campi conosciuti anche dopo un campo generico senza ripeterne i valori", () => {
  const root = document.createElement("main");
  root.innerHTML = '<input><input id="firstName" value="Privato"><input id="email" type="email"><input id="phone" data-private><button class="sr-only"></button>';
  document.body.append(root);
  try {
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))])
      el.getBoundingClientRect = () => new DOMRect(0,0,50,24);
    const passi = controlliPagina();
    expect(passi.map(p => p[2]?.id)).toEqual(["","firstName","email"]);
    expect(passi[1][1]).toContain("nome");
    expect(passi[2][1]).toContain("email");
    expect(passi.map(p => p[1]).join(" ")).not.toContain("Privato");
  } finally { root.remove(); }
});

it("indica il riepilogo ed evita i campi dentro sezioni chiuse anche con dimensioni non nulle", () => {
  const root = document.createElement("main");
  root.innerHTML = "<details><summary>Opzioni</summary><details><summary>Altro</summary><input></details><textarea></textarea></details>";
  document.body.append(root);
  try {
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))])
      el.getBoundingClientRect = () => new DOMRect(0,0,50,24);
    expect(controlliPagina().map(p => p[2]?.tagName)).toEqual(["SUMMARY"]);
    root.querySelector("details")!.open = true;
    expect(controlliPagina().map(p => p[2]?.tagName)).toContain("TEXTAREA");
    expect(controlliPagina().map(p => p[2]?.tagName)).not.toContain("INPUT");
  } finally { root.remove(); }
});

it("nelle viste brevi usa un secondo punto distinto e non legge dati privati nella guida", () => {
  const root = document.createElement("main");
  root.innerHTML = '<h1>Interventi</h1><p data-private>Non divulgare</p><p>Caricamento…</p><div role="status">Nessun intervento in programma</div>';
  document.body.append(root);
  try {
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) el.getBoundingClientRect = () => new DOMRect(5,5,50,24);
    const path = "/campo/interventi";
    const p = percorsoModulo(path)!;
    const rileggi = () => controlliPagina(p, ordine[p.vista], [], suggerimentoVista(path));
    expect(rileggi().map(x=>x[2]?.tagName)).toEqual(["H1","DIV"]);
    expect(rileggi()[1][1]).toContain("prossimo intervento");
    root.querySelector("div")!.remove();
    expect(rileggi()).toHaveLength(1);
    expect(suggerimentoVista("/campo/lavoro/DATO/foto")).toContain("foto");
    expect(suggerimentoVista("/campo/lavoro/DATO/foto")).not.toContain("DATO");
    expect(suggerimentoVista("/azienda/sms/invio")).toContain("mittente");
  } finally { root.remove(); }
});

it("distingue l’editor delle campagne dai render e guida la chiusura del cantiere", () => {
  for (const area of ["azienda", "admin"]) {
    const path = "/"+area+"/marketing/email/campagna/demo/editor";
    expect(percorsoModulo(path)?.titolo).toContain("campagna email");
    expect(riferimenti(path).map(x=>x[0])).toEqual(["paragrafo","font","dimensione","anteprima"].map(k=>'[data-guida-mail="'+k+'"]'));
  }
  const silvio = "/azienda/impostazioni/silvio-commesse";
  expect(percorsoModulo(silvio)?.vista).toBe("config");
  expect(riferimenti(silvio)[0][1]).toContain("GG/MM");
  expect(riferimenti(silvio)[1][1]).toContain("ultimo giorno");
});

it("distingue la vista bloccata dalla pagina caricata senza copiare i dati del cliente", async () => {
  const {recuperoVista} = await import("@/lib/silvio/recuperoVista");
  const area = document.createElement("main");
  area.innerText = "Rapportino giornaliero";
  const pagina = "/campo/lavoro/123/rapportino";
  expect(recuperoVista(pagina, area)).toBeUndefined();
  area.innerText = "Cliente privato. Non riesco a verificare i rapporti o il tuo ruolo.";
  expect(recuperoVista(pagina, area)?.testo).toContain("bozza");
  expect(recuperoVista(pagina, area)?.testo).not.toContain("privato");
  expect(recuperoVista("/campo/magazzino", area)).toBeUndefined();
  area.innerText = "Elenco rapporti";
  expect(recuperoVista(pagina, area)).toBeUndefined();
});

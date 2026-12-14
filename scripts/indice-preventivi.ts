/** bun scripts/indice-preventivi.ts <directory containing Controlli and Simulazioni> */
import { SALES_AREAS } from "../src/lib/moduli-vendita/areas";
import { FULL_MODULE_COVERS } from "../src/lib/moduli-vendita/fullModuleCatalog";
import { settore } from "../src/lib/moduli-vendita/settori";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import path from "node:path";
const out = path.resolve(process.argv[2] || "../EIC-262");
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const prices: { id: string; total: number; missing: string[] }[] = JSON.parse(
  readFileSync(path.join(out, "Simulazioni/verifica.json"), "utf8"),
);
const cards = [];
mkdirSync(path.join(out, "Immagini"), { recursive: true });
const images = new Map<string, string>();
for (const area of SALES_AREAS) {
  for (const m of area.interventions) {
    const key = area.id + "/" + m.id;
    const cover = FULL_MODULE_COVERS[key];
    if (!images.has(cover)) {
      const image = "Immagini/" + images.size + path.extname(cover);
      copyFileSync("public" + cover, path.join(out, image));
      images.set(cover, image);
    }
    const demo = settore(area.id);
    const fv = area.id === "fotovoltaico";
    const price = demo && prices.find((p) => p.id === m.id);
    if (demo && (!price || price.missing.length)) throw Error(key);
    const source = demo
      ? "Simulazioni/" + key + ".pdf"
      : "Controlli/" +
        key +
        "/" +
        (fv
          ? m.id + "-base.html"
          : area.id === "serramenti"
            ? "serramenti-" + m.id + ".pdf"
            : area.id === "tetti"
              ? m.id + "-base.pdf"
              : ((
                  {
                    "pareti-soffitti": "ristrutturazioni",
                    pergole: "ristrutturazioni",
                    facciate: "ristrutturazioni",
                    sport: "ristrutturazioni",
                    giardini: "pavimenti",
                    termoidraulica: "termoidraulico",
                  } as Record<string, string>
                )[area.id]?.concat("-", m.id, "-base.pdf") ??
                area.id + "-" + m.id + "-base.pdf"));
    const file =
      fv && existsSync(path.join(out, source.replace(/\.html$/, ".pdf")))
        ? source.replace(/\.html$/, ".pdf")
        : source;
    if (!existsSync(path.join(out, file))) throw Error(file);
    cards.push(
      `<a target="_blank" rel="noopener" data-area="${area.id}" href="${file}"><img loading="lazy" src="${images.get(cover)}" alt=""><div><small>${escape(area.title)}</small><h2>${escape(m.title)}</h2><p>${escape(m.summary)}</p></div><footer>${price ? price.total.toLocaleString("it-IT", { style: "currency", currency: "EUR" }) + " IVA incl." : "Esempio"} <b>${file.endsWith(".html") ? "HTML" : "PDF"} ↗</b></footer></a>`,
    );
  }
}
const html = `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Modelli di preventivo · Edilizia in Cloud</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f4f6f7;color:#152f3b;font:16px/1.45 system-ui}header{background:#123745;color:white;padding:42px 6%}h1{font-size:clamp(28px,4vw,48px);margin:10px 0;letter-spacing:-.04em}header p{max-width:760px;color:#d0dfe6}header a{color:#92edd7}nav{background:#f4f6f7;position:sticky;top:0;padding:16px 6%;display:flex;align-items:center;gap:12px;flex-wrap:wrap}select,input{font:inherit;padding:12px;border:1px solid #bdcbd3;border-radius:8px;max-width:100%;flex:1;min-width:180px}main{display:grid;gap:18px;grid-template-columns:repeat(auto-fill,minmax(min(100%,285px),1fr));padding:10px 6% 60px}main a{overflow:hidden;display:flex;flex-direction:column;text-decoration:none;background:white;border-radius:16px;color:inherit;box-shadow:0 2px 6px #19374612}main a:hover,main a:focus{outline:2px solid #13826d}img{width:100%;height:174px;object-fit:cover;object-position:50% 40%}div{padding:18px;flex:1}h2{font-size:21px;margin:6px 0;line-height:1.2}div p{color:#516570;margin:10px 0 0;font-size:14px}small,b{color:#087262;font-weight:650}footer{margin:0 18px;padding:14px 0;border-top:1px solid #e4ecf1;display:flex;justify-content:space-between;font-size:14px}[hidden]{display:none}</style>
<header>EDILIZIA IN CLOUD &nbsp; / &nbsp; LIBRERIA DEMO<h1>${cards.length} preventivi in ${SALES_AREAS.length} aree</h1><p>Simulazioni con prezzi fittizi e immagini illustrative. Ogni modello ha una copertina dedicata.</p><a href="Confronto.pdf">Confronto PDF ↗</a> &nbsp; · &nbsp; <a href="Confronto.html">Prova le tre soluzioni e gli optional ↗</a></header>
<nav><input type="search" aria-label="Cerca" placeholder="Cerca un intervento…"><select aria-label="Area"><option value="">Tutte le aree</option>${SALES_AREAS.map((a) => '<option value="' + a.id + '">' + escape(a.title) + "</option>").join("")}</select><output aria-live="polite">${cards.length} risultati</output></nav>
<main>${cards.join("\n")}</main>
<script>const q=document.querySelector('input'),s=document.querySelector('select');function filter(){let n=0;for(const c of document.querySelectorAll('main a')){c.hidden=!!(s.value&&c.dataset.area!==s.value)||!q.value.toLowerCase().trim().split(/\\s+/).every(w=>c.textContent.toLowerCase().includes(w));if(!c.hidden)n++} document.querySelector('output').textContent=n+' risultati'}q.oninput=s.onchange=filter</script></html>`;
writeFileSync(path.join(out, "Catalogo.html"), html);
console.log(cards.length, images.size);

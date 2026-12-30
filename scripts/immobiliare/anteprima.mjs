// Eseguire dalla radice con node scripts/immobiliare/anteprima.mjs > /tmp/operazione.html.
// HTML autonomo, senza richieste al gestionale. Solo dati dello scenario di collaudo.
import { build } from "esbuild";
import { resolve } from "node:path";
const bundle = await build({
  entryPoints: ["scripts/immobiliare/ciclo.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  alias: { "@": resolve("src") },
});
const { ciclo, scenari } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const euro = (n) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(n);
const kpi = (nome, valore, nota) =>
  `<div><small>${nome}</small><strong>${euro(valore)}</strong>${nota}</div>`;
const tabella = (titoli, righe) =>
  `<div class="scroll"><table><thead><tr>${titoli.map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>${righe.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const fasi = [
  "Acquisto e finanziamento",
  "Tecnici",
  "Prima fattura lavori",
  "Seconda fattura lavori",
  "Incassi iniziali",
  "Saldi delle unità",
  "Rimborsi e interessi",
];
function pannello(scenario, i) {
  const r = ciclo(scenario),
    tot = r.piano.confronto.totali;
  const testo = [
    "Tutti i saldi sono incassati. Dopo i rimborsi e il riparto del margine la cassa si azzera.",
    "A luglio servono altri 26.000 € prima degli incassi di agosto. Il risultato ipotizza di coprire lo scoperto senza ulteriori oneri.",
    "A3 è rogitata, ma restano da incassare 225.000 €. La simulazione sospende il rimborso dei soci e il riparto.",
    "A3 resta disponibile. Il prezzo di 225.000 € è ancora una previsione. Non c’è un credito verso un acquirente.",
  ][i];
  const quote = r.movimenti.filter((m) => m.tipo === "distribuzione");
  const grafico = r.mesi
    .map(
      (m, k) =>
        `<div><b>${euro(m.saldo)}</b><span><i style="height:${Math.abs(m.saldo) / 8120}%;${m.saldo < 0 ? "top:100%;background:#c54b24" : ""}"></i></span><small>${["Gen 25", "Mar", "Mag", "Lug", "Ago", "Dic", "Gen 26"][k]}</small></div>`,
    )
    .join("");
  return `<article id="p${i}">
 <div class="kpi">
 ${kpi("Vendite concluse", r.vendite.venduto, r.finale.unita.filter((u) => u.stato === "rogitata").length + " rogiti su 4")}
 ${kpi("Costi incl. interessi", tot.costi.reale, "di cui 12.000 € di interessi")}
 ${i === 3 ? "<div><small>Margine finale</small><strong>In attesa</strong>Resta da vendere A3</div>" : kpi("Margine sulle vendite", tot.margine.reale, "prima delle imposte")}
 ${kpi("Da incassare", r.vendite.daIncassare, "sulle vendite concluse")}</div>
 <p class="esito ${i ? "attenzione" : ""}"><b>${["Conti in pareggio dopo il riparto", "Liquidità da coprire", "Incasso in sospeso", "Vendita in sospeso"][i]}</b> ${testo}</p>
 <div class="grid"><section><h2>Liquidità a fine mese</h2><p>Saldo iniziale zero · Solo mesi con movimenti</p>
 <div class="scroll"><div class="grafico">${grafico}</div></div>
 <details><summary>Movimenti di cassa</summary>${tabella(
   ["Fase", "Entrate", "Uscite", "Saldo"],
   r.mesi.map((m, k) => [
     fasi[k],
     euro(m.entrate),
     euro(m.uscite),
     euro(m.saldo),
   ]),
 )}</details>
 </section><section><h2>Le quattro unità</h2><p>Dalla situazione demo allo scenario selezionato</p>
 ${tabella(
   ["Unità", "Inizio", "Prezzo", "Incassato alla fine"],
   r.finale.unita.map((u, k) => [
     u.sigla,
     r.iniziale.unita[k].stato,
     euro(u.listino),
     euro(u.movimenti.reduce((n, m) => n + m.importo, 0)),
   ]),
 )}
 <p>Incassi iniziali di 208.200 € inclusi una sola volta.</p></section>
 <section><h2>Acquisto e cantiere</h2>
 ${tabella(
   ["Voce", "Budget", "Scenario"],
   r.costi.map((c) => [c.nome, euro(c.previsto), euro(c.importo)]),
 )}
 <p>Due DDT e due fatture. Residuo ordine dopo la prima fattura ${euro(r.parziale.residuoOrdine)}, dopo la seconda ${euro(r.completo.residuoOrdine)}.</p></section>
 <section><h2>Mutuo e soci</h2>
 ${tabella(
   ["Fonte", "Versato", "Rimborsato", "Utile ripartito"],
   r.investitori.fonti.map((f) => [
     f.fonte.nome,
     euro(f.versato),
     euro(f.rimborsato),
     f.fonte.tipo === "banca"
       ? "—"
       : euro(quote.find((m) => m.fonteId === f.fonte.id)?.importo ?? 0),
   ]),
 )}
 <p>Mutuo al 4% per un anno. Riparto ipotetico 75% all’impresa e 25% al socio, subordinato all’incasso di tutti i saldi.</p></section></div></article>`;
}
console.log(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Via dei Platani · Simulazione locale</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f7;color:#162f39;font:14px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1180px;margin:auto;padding:28px 20px}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-weight:650}header span{color:#056859;background:#d9f1e8;padding:5px 10px;border-radius:5px}h1{font-size:clamp(25px,4vw,36px);line-height:1.15;letter-spacing:-.04em;margin:26px 0 6px}p,small,footer{color:#506677}p{margin:5px 0 14px}small{font-size:13px}h2{font-size:18px;margin:0}input{position:absolute;opacity:0;width:1px}label{border-radius:6px;display:inline-block;margin:4px 5px 4px 0;background:white;cursor:pointer;padding:9px 14px;font-weight:600;border:1px solid #d5dee1}input:checked+label{background:#173e4d;color:white}input:focus-visible+label{outline:3px solid #299d86}article{display:none}${scenari.map((_, k) => "#s" + k + ":checked~#p" + k).join(",")}{display:block}
.kpi,.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.kpi{grid-template-columns:repeat(4,minmax(0,1fr));margin:18px 0 12px}.kpi>div,section{background:white;border:1px solid #dde5e8;padding:18px;border-radius:10px}.kpi>div{font-size:12px;color:#527080}.kpi strong{display:block;color:#193e4d;font-size:clamp(19px,2.4vw,29px);letter-spacing:-.04em}.esito{padding:14px;background:#dff3ea;color:#075b49;border-left:4px solid #13826c}.esito b{margin-right:8px}.attenzione{background:#fff0d6;color:#83481d;border-color:#d28329}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:right;font-size:13px;padding:9px 4px;border-bottom:1px solid #e6ecef}th{color:#54707d;font-size:12px}th:first-child,td:first-child{text-align:left}section p{font-size:13px;margin:9px 0}summary{cursor:pointer;color:#14596c;font-weight:600}.grafico{display:flex;min-width:420px;justify-content:space-around;text-align:center;padding:10px 0 16px}.grafico div{flex:1;font-size:11px}.grafico span{display:block;height:108px;position:relative;margin:7px 0 11px;background:linear-gradient(#edf2f4 1px,transparent 1px) 0 0/100% 33%;border-bottom:1px solid #b2c5ca}.grafico i{position:absolute;bottom:0;left:22%;width:56%;background:#13826c;border-radius:3px 3px 0 0}footer{margin-top:20px;font-size:13px}
@media(max-width:800px){main{padding:16px 12px}.grid{grid-template-columns:100%}.kpi{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.kpi>div,section{padding:12px}label{font-size:13px;padding:8px}.grafico small{font-size:11px}}
summary{display:flex;align-items:center;justify-content:space-between;list-style:none;min-height:44px}summary::-webkit-details-marker{display:none}summary::after{content:"+";font:500 20px system-ui}details[open]>summary::after{content:"−"}
</style><main><header>EDILIZIA IN CLOUD &nbsp; / &nbsp; Demo Azienda 2<span>Simulazione locale · Nessun salvataggio</span></header>
<h1>Residenza Via dei Platani</h1><p>4 appartamenti · 372 m² · Scenari al netto IVA, prima delle imposte</p>
${scenari.map((s, k) => `<input type="radio" name="scelta" id="s${k}" ${k ? "" : "checked"}><label for="s${k}">${s}</label>`).join("")}
${scenari.map(pannello).join("")}
<footer>La demo parte da 402.000 € di vendite confermate. La stima iniziale di 620.000 € viene confrontata con un obiettivo di 812.000 € pari ai prezzi delle unità. Calendario, acquisto, mutuo, soci, lavori e nuovi incassi sono ipotesi. La cassa è semplificata al netto IVA e non equivale al saldo bancario. Nessuna registrazione contabile o distribuzione reale.</footer></main></html>`);

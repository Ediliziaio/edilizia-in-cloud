import {
  livelli,
  riepilogo,
  validaRiga,
  videoValido,
  type Proposta,
} from "./propostaCombinata";

const html = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Standalone client copy. Serialize only public fields, never the source draft. */
export function propostaInterattiva(p: Proposta) {
  if (
    !p.cliente.trim() ||
    !p.azienda.trim() ||
    !p.righe.every(validaRiga) ||
    !videoValido(p.video) ||
    !riepilogo(p.righe, 0).voci.length ||
    !Number.isInteger(p.rate) ||
    p.rate < 1 ||
    p.rate > 36
  )
    throw Error("Proposta incompleta");
  const rows = p.righe
    .map((r) => {
      const net = Math.round(r.quantita * r.prezzo * 100);
      const gross = net + Math.round((net * r.iva) / 100);
      return `<label class="row" data-level="${r.livello}" data-price="${gross}" data-days="${r.giorni}">
    ${r.optional ? '<input type="checkbox" ' + (r.incluso ? "checked" : "") + ">" : '<span aria-hidden="true">✓</span>'}
    <span><strong>${html(r.descrizione)}</strong><small>${r.optional ? "Optional · " : ""}${r.quantita} ${html(r.unita)} × ${r.prezzo.toFixed(2).replace(".", ",")} € · IVA ${r.iva}% · ${r.giorni} gg</small></span>
    <b>${(gross / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" })}</b></label>`;
    })
    .join("");
  return `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <title>Confronto delle soluzioni</title>
 <style>*{box-sizing:border-box}body{max-width:900px;margin:auto;padding:5vw 20px;font:16px/1.45 system-ui;color:#123445;background:#f4f7f8}header,section,footer{padding:24px;border-radius:20px;margin-bottom:16px;background:white}header{background:#123445;color:white}header a{color:#8ce5cb}h1{font-size:clamp(23px,5vw,36px);line-height:1.16;margin:.5em 0;overflow-wrap:anywhere}nav{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0}button{font:inherit;font-weight:bold;border:1px solid #b5c8d1;background:white;color:#123445;border-radius:12px;padding:14px 5px;cursor:pointer}button[aria-pressed=true],footer button{background:#086a5c;color:white;border-color:#086a5c}button span,small{display:block;font-weight:400;font-size:13px}small{color:#556871}.row{display:grid;grid-template-columns:22px 1fr auto;align-items:center;gap:12px;padding:18px 0;border-bottom:1px solid #dfe7ea;overflow-wrap:anywhere;break-inside:avoid}.row:last-child{border:0}.row[hidden]{display:none}input{width:20px;height:20px;accent-color:#086a5c;margin:0}output{font-size:28px;font-weight:bold;display:block}footer button{padding:12px 20px}p{margin:8px 0 16px}@media(max-width:520px){body{font-size:14px;padding:12px}section,header,footer{padding:16px}.row b{grid-column:2}.row{grid-template-columns:20px 1fr}button span{font-size:11px}}@media print{footer button,nav button[aria-pressed=false],.row:has(input:not(:checked)){display:none}header,button[aria-pressed=true]{color:black;background:white}footer{break-inside:avoid}}@media print{nav button[aria-pressed=false],footer button,.row[hidden],.row:has(input:not(:checked)){display:none}header,section,footer{padding:10px}body{background:white;padding:0}.row,footer{break-inside:avoid}}</style>
 <header>${html(p.azienda)}<h1>Proposta per ${html(p.cliente)}</h1>${p.video ? '<a target="_blank" rel="noopener noreferrer" href="' + html(p.video) + '">Guarda la presentazione</a>' : ""}</header>
 <p>Seleziona una soluzione e scegli gli optional. Il totale include l’IVA. Le scelte restano sul dispositivo fino alla chiusura della pagina.</p>
 <nav>${livelli.map((l,i) => "<button>" + l + (p.consigliata===i?" · Consigliata":"") + "<span></span></button>").join("")}</nav>
 <section>${rows}</section>
 <footer aria-live="polite">Soluzione selezionata · <strong id="scelta"></strong><br>Totale indicativo<output></output><p id="detail"></p><button onclick="window.print()">Stampa o salva la scelta</button><p>Simulazione senza impegno. Per confermare la soluzione, contatta l’impresa. La selezione non invia dati né ordini.</p></footer>
 <script>
 const rows=[...document.querySelectorAll('.row')],buttons=[...document.querySelectorAll('nav button')],money=c=>(c/100).toLocaleString('it-IT',{style:'currency',currency:'EUR'}),n=${p.rate};
 let level=${[0,1,2].includes(p.consigliata??-1)?p.consigliata:0};
 function render(){
 buttons.forEach((b,i)=>{
 let total=0,days=0;
 rows.forEach(r=>{const box=r.querySelector('input');r.hidden=+r.dataset.level>level;if(+r.dataset.level<=i&&(!box||box.checked)){total+=+r.dataset.price;days+=+r.dataset.days}});
 b.setAttribute('aria-pressed',String(i===level));b.querySelector('span').textContent=money(total);
 if(i===level){document.getElementById('scelta').textContent=b.firstChild.textContent;document.querySelector('output').textContent=money(total);const base=Math.floor(total/n),extra=total%n;document.getElementById('detail').textContent=days+' giorni in sequenza · Pagamenti indicativi senza interessi — '+(extra?extra+' × '+money(base+1)+' + ':'')+(n-extra)+' × '+money(base);}
 });
 }
 buttons.forEach((b,i)=>b.onclick=()=>{level=i;render()});document.onchange=render;render();
 </script></html>`;
}

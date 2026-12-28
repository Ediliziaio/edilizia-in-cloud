/**
 * La firma della casella in fondo alle email (28/12/2026).
 *
 * Fino a oggi la aggiungevano solo la scheda cliente e l'invio rapido: dalla Posta, dalle Conversazioni,
 * dalle automazioni le email partivano senza, mentre il profilo prometteva «a tutte».
 * Chi scrive la vede e può toglierla; `email-send` la aggiunge a ogni email che arriva senza.
 * Nessun import: questo file gira sia nel browser sia nella funzione.
 */
export interface FirmaCasella { signature_html?: string | null; signature_text?: string | null }

const SEGNO_ORIGINALE = "----- Messaggio originale -----";
const SEGNO_FIRMA = "data-firma-casella";
const SENZA_FIRMA = '<span data-senza-firma="1"></span>';
const CARATTERE = "font-family:Arial,Helvetica,sans-serif;";
const scappa = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const compatto = (s: string) => s.replace(/\s+/g, " ").trim();
const soloTesto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Incollando da Outlook restano «¬», spazi speciali e righe vuote in serie. */
export function pulisciFirma(testo: string): string {
  return testo.replace(/\r\n?/g, "\n").replace(/¬|\u00AD|\u200B|\uFEFF/g, "").replace(/\u00A0/g, " ")
    .replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Un logo che si vede anche a casa di chi riceve: https, e non un indirizzo firmato che scade. */
export function logoPerFirma(url: string | null | undefined): string | null {
  return url && /^https:\/\//i.test(url) && !/[?&]token=|\/object\/sign\//i.test(url) ? url : null;
}

export function logoNellaFirma(html: string | null | undefined): string | null {
  return logoPerFirma(html?.match(/<img[^>]*\bsrc="([^"]+)"/i)?.[1].replace(/&amp;/g, "&"));
}

/** Un logo largo (scritta orizzontale) di fianco al nome non si leggerebbe: va sopra, più grande. */
export const larghezzaLogo = (larghezza: number, altezza: number): number =>
  !larghezza || !altezza ? 110 : larghezza / altezza >= 2.2 ? 240 : larghezza < altezza ? 80 : 110;
const larghezzaSalvata = (html: string | null | undefined) => Number(html?.match(/<img[^>]*\bwidth="(\d+)"/i)?.[1]) || 110;

/** Email e siti diventano cliccabili; il resto è testo. */
function conCollegamenti(riga: string): string {
  return riga.split(/([^\s<>"]+@[^\s<>"]+\.[a-z]{2,}|(?:https?:\/\/|www\.)[^\s<>"]+)/gi).map((pezzo, i) => {
    if (i % 2 === 0) return scappa(pezzo);
    const dove = /^https?:/i.test(pezzo) ? pezzo : pezzo.includes("@") && !/^www\./i.test(pezzo) ? `mailto:${pezzo}` : `https://${pezzo}`;
    return `<a href="${scappa(dove)}" style="color:#1d4ed8;text-decoration:none">${scappa(pezzo)}</a>`;
  }).join("");
}

const eSaluto = (riga: string) => /^(cordial|distint|un saluto|saluti|grazie|buon)/i.test(riga.trim());
const eRigaDivisoria = (riga: string) => /^\s*[_\-–—=*]{4,}\s*$/.test(riga);

/**
 * L'impaginazione: logo a sinistra (sopra, se è largo), nome in evidenza, recapiti sotto; quello che segue una riga di
 * trattini (l'avviso di riservatezza) in piccolo. Tabelle e stili in linea, perché Outlook legge solo quelli.
 */
export function htmlFirma(testo: string, logo?: string | null, larghezza = 110): string | null {
  const righe = pulisciFirma(testo).split("\n");
  if (!righe.join("") && !logo) return null;
  const divisoria = righe.findIndex(eRigaDivisoria);
  const principali = (divisoria < 0 ? righe : righe.slice(0, divisoria)).join("\n").trim();
  const avviso = divisoria < 0 ? "" : righe.slice(divisoria + 1).filter((r) => !eRigaDivisoria(r)).join("\n").trim();

  let nomeFatto = false;
  const dati = principali ? principali.split("\n").map((riga) => {
    if (!riga.trim()) return `<div style="height:8px;line-height:8px">&nbsp;</div>`;
    const nome = !nomeFatto && !eSaluto(riga);
    if (nome) nomeFatto = true;
    return `<div style="${nome ? "font-size:15px;line-height:21px;font-weight:bold;color:#0f172a" : "font-size:13px;line-height:19px;color:#475569"}">${conCollegamenti(riga.trim())}</div>`;
  }).join("") : "";
  const immagine = logo ? `<img src="${scappa(logo)}" alt="" width="${larghezza}" style="display:block;width:${larghezza}px;height:auto;border:0"/>` : "";
  const cella = "vertical-align:middle;";
  const sopra = larghezza > 150;
  const tabella = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${CARATTERE}"><tr>`
    + (immagine ? `<td style="${cella}padding:${sopra ? "0 0 12px 0" : "2px 16px 2px 0"}">${immagine}</td>${sopra ? "</tr><tr>" : ""}` : "")
    + (dati ? `<td style="${cella}padding:2px 0 2px 14px;border-left:3px solid #2563eb">${dati}</td>` : "")
    + "</tr></table>";
  const piccolo = avviso ? `<div style="${CARATTERE}margin-top:12px;max-width:640px;font-size:11px;line-height:15px;color:#94a3b8">${avviso.split("\n").map((r) => conCollegamenti(r.trim())).join("<br/>")}</div>` : "";
  return (immagine || dati ? tabella : "") + piccolo;
}

/** La firma pronta da mostrare e da spedire. L'html si rifà sempre dal testo: vale anche per le firme già salvate. */
export function anteprimaFirma(f: FirmaCasella | null | undefined): { testo: string; html: string } | null {
  const testo = pulisciFirma(f?.signature_text ?? "");
  const html = htmlFirma(testo, logoNellaFirma(f?.signature_html), larghezzaSalvata(f?.signature_html));
  return html ? { testo, html } : null;
}

/** L'autore ha tolto la firma da questa email: chi spedisce non deve rimetterla. */
export const senzaFirma = <T extends { html: string }>(corpo: T): T => ({ ...corpo, html: corpo.html + SENZA_FIRMA });

/**
 * Il messaggio con la firma. In una risposta sta sopra il messaggio originale, dove la si legge.
 * Non la mette due volte: riprovando un invio, o se il testo la contiene già.
 */
export function conFirma<H extends string | null, T extends string | null>(corpo: { html: H; text: T }, f: FirmaCasella | null | undefined): { html: H; text: T } {
  const { html, text } = corpo as { html: string | null; text: string | null };
  if (html?.includes("data-senza-firma")) return { html: html.split(SENZA_FIRMA).join("") as H, text: text as T };
  const firma = anteprimaFirma(f);
  if (!firma || (!html && !text)) return corpo;

  const inizio = html?.indexOf(SEGNO_ORIGINALE) ?? -1;
  const htmlScritto = html ? (inizio < 0 ? html : html.slice(0, inizio)) : "";
  const cercata = compatto(firma.testo);
  const giaScritta = (dove: string) => !!cercata && compatto(dove).includes(cercata);
  if (htmlScritto.includes(SEGNO_FIRMA) || giaScritta((text ?? "").split(SEGNO_ORIGINALE)[0]) || giaScritta(soloTesto(htmlScritto))) return corpo;

  let nuovoHtml = html;
  if (html) {
    const blocco = `<div ${SEGNO_FIRMA}="1" style="margin-top:24px">${firma.html}</div>`;
    const punto = inizio < 0 ? html.search(/<\/body>/i) : Math.max(htmlScritto.lastIndexOf("<p"), htmlScritto.lastIndexOf("<div"), 0);
    nuovoHtml = punto < 0 ? html + blocco : html.slice(0, punto) + blocco + html.slice(punto);
  }
  let nuovoTesto = text;
  if (text && firma.testo) {
    const punto = text.indexOf(SEGNO_ORIGINALE);
    nuovoTesto = punto < 0 ? `${text}\n\n-- \n${firma.testo}` : `${text.slice(0, punto).trimEnd()}\n\n-- \n${firma.testo}\n\n${text.slice(punto)}`;
  }
  return { html: nuovoHtml as H, text: nuovoTesto as T };
}

// src/lib/orders/generali/letteraTrasmissione.ts
// La lettera che accompagna il SAL al committente (generale_sal_lettere, 20290822210000): il SAL di
// contratto della commessa generale e il SAL di qualsiasi commessa.
// Il testo è dell'utente (editor nell'app); gli importi no: si ricalcolano dal SAL a ogni apertura,
// così la lettera dice sempre quello che dice il verbale. Da qui escono l'anteprima, la stampa
// (PDF dal browser) e il file Word: lo stesso HTML per tutti e tre.
import DOMPurify from "dompurify";
import { arrotonda } from "./contratto";
import { accentoDocumento, evidenzaDocumento } from "../../../../supabase/functions/_shared/stileDocumenti";
import { marchioScelto, normalizzaHex, schiarisci } from "../../../../supabase/functions/_shared/temaColori";

/**
 * Il SAL come lo legge la lettera: vale per il SAL di contratto della generale e per il SAL di
 * qualsiasi commessa (sal_records + certificato). Importi del periodo, ritenuta e netto del certificato.
 */
export interface SalLettera {
  numero: number;
  data: string | null;
  dal: string | null;
  al: string | null;
  /** Cumulativo già contabilizzato dai SAL prima di questo, nel gestionale. */
  precedente: number;
  /** Lavori di questo SAL (al lordo delle trattenute). */
  lordo: number;
  ritenutaPct: number;
  ritenuta: number;
  recuperoPct: number;
  recupero: number;
  /** Altre detrazioni del certificato nel periodo (penali, contestazioni…). */
  altreDetrazioni?: number;
  altreDetrazioniNota?: string | null;
  netto: number;
  /** SAL ancora in bozza: gli importi possono cambiare e la data del verbale è quella dell'emissione. */
  bozza?: boolean;
}

/** I riferimenti del contratto che finiscono nell'oggetto e nell'apertura. */
export interface ContrattoLettera {
  cig?: string | null;
  cup?: string | null;
  riferimento?: string | null;
}

export interface LetteraTrasmissione {
  versione: 1;
  luogo: string;
  /** Data della lettera, ISO (aaaa-mm-gg). */
  data: string;
  /** Blocco del destinatario, una riga per riga («Spett.le», ente, ufficio, PEC, alla c.a. …). */
  destinatario: string;
  oggetto: string;
  /** HTML dell'editor: il testo prima del quadro economico. */
  apertura: string;
  /** HTML dell'editor: il testo dopo gli importi (richiesta, saluti). */
  chiusura: string;
  /** HTML dell'editor: l'elenco degli allegati. Vuoto = niente sezione «Allegati». */
  allegati: string;
  firmatario: string;
  ruoloFirmatario: string;
  /**
   * Contabilità già fatte FUORI dal gestionale (SAL emessi prima di usarlo): entrano nel quadro economico
   * come «contabilità precedenti» insieme ai SAL del gestionale. Il verbale del SAL non le conosce.
   */
  precedentiEsterni: number;
  /** Mostra il quadro economico del contratto (importo, precedenti, residuo, eccedenza). */
  mostraQuadro: boolean;
}

/** Dati fissi che passano da una lettera alla successiva della stessa generale. */
export const CAMPI_FISSI = ["luogo", "destinatario", "firmatario", "ruoloFirmatario", "precedentiEsterni", "mostraQuadro"] as const;

export interface AziendaLettera {
  nome: string;
  indirizzo: string | null;
  /** Comune della sede: il luogo della lettera. */
  citta: string | null;
  partitaIva: string | null;
  codiceFiscale: string | null;
  pec: string | null;
  email: string | null;
  telefono: string | null;
  logoUrl: string | null;
  colore: string | null;
  /** Il secondario dell'azienda, se scelto: il filetto della testata. */
  coloreSecondario?: string | null;
}

export interface CommessaLettera {
  codice: string | null;
  nome: string;
  cliente: string | null;
}

/** Il committente dalla sua scheda cliente: serve quando la commessa non ne ha il nome scritto. */
export interface ClienteLettera {
  nome: string | null;
  /** Via e numero. */
  indirizzo: string | null;
  /** «20121 Milano (MI)». */
  cittaRiga: string | null;
}

/** «Spett.le» + committente + indirizzo: il nome scritto sulla commessa vince su quello della scheda. */
export function destinatarioPredefinito(commessa: Pick<CommessaLettera, "cliente">, cliente?: ClienteLettera | null): string {
  const nome = commessa.cliente?.trim() || cliente?.nome?.trim() || "";
  const righe = nome ? [nome, cliente?.indirizzo?.trim() ?? "", cliente?.cittaRiga?.trim() ?? ""] : [];
  return ["Spett.le", ...righe].filter(Boolean).join("\n");
}

export interface NumeriLettera {
  /** Valore del contratto aggiornato (lavori ribassati + sicurezza + atti). null = contratto senza importo. */
  contratto: number | null;
  /** Contabilità fuori dal gestionale + SAL del gestionale prima di questo. */
  precedenti: number;
  residuo: number | null;
  /** Lavori di questo SAL (lordo del periodo). */
  presente: number;
  /** Quanto questo SAL supera il residuo. 0 se ci sta. */
  eccedenza: number;
  eccedenzaPct: number | null;
  quinto: number | null;
  ritenutaPct: number;
  ritenuta: number;
  recuperoPct: number;
  recupero: number;
  altre: number;
  altreNota: string | null;
  /**
   * Quanto manca perché le righe tornino col netto del certificato: l'arrotondamento rinviato al
   * certificato dopo (o restituito da quello prima). 0 quasi sempre.
   */
  arrotondamento: number;
  netto: number;
}

export function numeriLettera(sal: SalLettera, valoreContratto: number | null, precedentiEsterni: number): NumeriLettera {
  const esterni = Number.isFinite(precedentiEsterni) ? Math.max(0, precedentiEsterni) : 0;
  const precedenti = arrotonda(esterni + sal.precedente);
  const residuo = valoreContratto === null ? null : arrotonda(valoreContratto - precedenti);
  const eccedenza = residuo === null ? 0 : Math.max(0, arrotonda(sal.lordo - Math.max(0, residuo)));
  return {
    contratto: valoreContratto,
    precedenti,
    residuo,
    presente: sal.lordo,
    eccedenza,
    eccedenzaPct: valoreContratto ? Math.round((eccedenza / valoreContratto) * 10000) / 100 : null,
    quinto: valoreContratto === null ? null : arrotonda(valoreContratto * 0.2),
    ritenutaPct: sal.ritenutaPct,
    ritenuta: sal.ritenuta,
    recuperoPct: sal.recuperoPct,
    recupero: sal.recupero,
    altre: arrotonda(sal.altreDetrazioni ?? 0),
    altreNota: sal.altreDetrazioniNota?.trim() || null,
    arrotondamento: (() => {
      const d = arrotonda(sal.netto - (sal.lordo - sal.ritenuta - sal.recupero - (sal.altreDetrazioni ?? 0)));
      return Math.abs(d) >= 0.01 ? d : 0;
    })(),
    netto: sal.netto,
  };
}

// ── Formati ──────────────────────────────────────────────────────────────────
// In italiano Intl non separa le migliaia sotto i 10.000 («2500,00 €»): in una lettera all'ente si scrive «2.500,00 €».
const EURO = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as Intl.NumberFormatOptions);
const PCT = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const euroLettera = (n: number) => EURO.format(n).replace(/\u00a0/g, " ");
export const percentoLettera = (n: number) => `${PCT.format(n)}%`;
export const dataLettera = (iso: string | null) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const [a, m, g] = iso.slice(0, 10).split("-");
  return `${g}/${m}/${a}`;
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const righe = (s: string) => esc(s.trim()).replace(/\r?\n/g, "<br/>");
/** L'HTML dell'editor passa da DOMPurify anche qui: il contenuto salvato può arrivare da chiunque scriva la riga. */
const pulito = (html: string) => DOMPurify.sanitize(html ?? "", {
  ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "span", "a"],
  ALLOWED_ATTR: ["style", "href"],
});
const testoVuoto = (html: string) => pulito(html).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() === "";

// ── La lettera di partenza ──────────────────────────────────────────────────
/**
 * La prima stesura: testo standard con i dati del contratto e del SAL. Se c'è una lettera di un SAL
 * precedente della stessa generale, i dati fissi (destinatario, firmatario, contabilità esterne…)
 * vengono da lì: si scrivono una volta sola.
 */
export function letteraPredefinita(args: {
  sal: SalLettera;
  contratto: ContrattoLettera | null;
  commessa: CommessaLettera;
  azienda: Pick<AziendaLettera, "citta"> | null;
  precedente?: Partial<LetteraTrasmissione> | null;
  oggi: string;
  /** Committente pubblico (default): testo da appalto pubblico. Privato: richiesta di pagamento. */
  pubblico?: boolean;
  /** La scheda del committente, per il destinatario quando la commessa non ne ha il nome. */
  cliente?: ClienteLettera | null;
}): LetteraTrasmissione {
  const { sal, contratto, commessa, azienda, precedente, oggi, pubblico, cliente } = args;
  const fissi = precedente ?? {};
  const precedentiEsterni = typeof fissi.precedentiEsterni === "number" ? fissi.precedentiEsterni : 0;
  const base: Omit<LetteraTrasmissione, "oggetto" | "apertura" | "chiusura" | "allegati"> = {
    versione: 1,
    luogo: fissi.luogo?.trim() || azienda?.citta?.trim() || "",
    data: oggi,
    destinatario: fissi.destinatario?.trim() || destinatarioPredefinito(commessa, cliente),
    firmatario: fissi.firmatario ?? "",
    ruoloFirmatario: fissi.ruoloFirmatario?.trim() || "Il Legale Rappresentante",
    precedentiEsterni,
    mostraQuadro: fissi.mostraQuadro ?? true,
  };
  return { ...base, ...testiPredefiniti({ sal, contratto, commessa, precedentiEsterni, data: base.data, pubblico }) };
}

/** Solo i testi (oggetto, apertura, chiusura, allegati): «Rigenera il testo» li rifà senza toccare i dati fissi. */
export function testiPredefiniti(args: {
  sal: SalLettera;
  contratto: ContrattoLettera | null;
  commessa: CommessaLettera;
  precedentiEsterni: number;
  data: string;
  pubblico?: boolean;
}): Pick<LetteraTrasmissione, "oggetto" | "apertura" | "chiusura" | "allegati"> {
  const { sal, contratto, commessa, precedentiEsterni } = args;
  const pubblico = args.pubblico !== false;
  const nomeLavori = commessa.nome.trim() || commessa.codice || "Contratto";
  const codici = [contratto?.cig ? `CIG ${contratto.cig}` : null, contratto?.cup ? `CUP ${contratto.cup}` : null].filter(Boolean).join(" – ");
  const oggetto = [nomeLavori, codici, `Trasmissione dello stato di avanzamento n. ${sal.numero}`].filter(Boolean).join(" – ");
  const periodo = sal.al
    ? sal.dal ? ` per i lavori eseguiti dal ${dataLettera(sal.dal)} al ${dataLettera(sal.al)}` : ` per i lavori eseguiti fino al ${dataLettera(sal.al)}`
    : "";
  const rif = contratto?.riferimento?.trim() ? ` (${esc(contratto.riferimento.trim())})` : "";
  const paragrafi = [
    `<p>Con riferimento al contratto in oggetto${rif}, la scrivente impresa trasmette lo stato di avanzamento n. ${sal.numero}${periodo}.</p>`,
  ];
  if (precedentiEsterni > 0) {
    paragrafi.push(`<p>Il verbale allegato riporta le sole contabilità registrate nel gestionale: le contabilità precedenti, pari a ${esc(euroLettera(precedentiEsterni))}, sono già state trasmesse e sono riepilogate nel quadro economico che segue.</p>`);
  }
  const chiusura = [
    pubblico
      ? "<p>Le prestazioni sono documentate dai giornali dei lavori e dai rapportini di cantiere, a disposizione del Direttore dei lavori per le verifiche in contraddittorio. Si chiede pertanto l'emissione del relativo certificato di pagamento.</p>"
      : "<p>I lavori indicati sono documentati nel verbale allegato. Si chiede il pagamento dell'importo netto indicato, secondo le condizioni del contratto, e si resta a disposizione per ogni chiarimento.</p>",
    "<p>Distinti saluti.</p>",
  ].join("");
  // In bozza la data del verbale non è ancora quella giusta: la fissa l'emissione.
  const allegati = `<ol><li>Verbale dello stato di avanzamento n. ${sal.numero}${sal.data && !sal.bozza ? ` del ${dataLettera(sal.data)}` : ""}.</li></ol>`;
  return { oggetto, apertura: paragrafi.join(""), chiusura, allegati };
}

/** Legge il jsonb salvato, tollerando campi mancanti o di tipo sbagliato. null = niente da leggere. */
export function leggiLettera(v: unknown): Partial<LetteraTrasmissione> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
  const n = Number(o.precedentiEsterni);
  const fuori: Partial<LetteraTrasmissione> = {
    luogo: s("luogo"), data: s("data"), destinatario: s("destinatario"), oggetto: s("oggetto"),
    apertura: s("apertura"), chiusura: s("chiusura"), allegati: s("allegati"),
    firmatario: s("firmatario"), ruoloFirmatario: s("ruoloFirmatario"),
    precedentiEsterni: o.precedentiEsterni === undefined || !Number.isFinite(n) ? undefined : n,
    mostraQuadro: typeof o.mostraQuadro === "boolean" ? o.mostraQuadro : undefined,
  };
  for (const k of Object.keys(fuori) as (keyof LetteraTrasmissione)[]) if (fuori[k] === undefined) delete fuori[k];
  return Object.keys(fuori).length ? fuori : null;
}

/** La lettera salvata sopra quella di partenza: i campi che mancano li dà la stesura standard. */
export function completaLettera(salvata: Partial<LetteraTrasmissione> | null, partenza: LetteraTrasmissione): LetteraTrasmissione {
  return { ...partenza, ...(salvata ?? {}), versione: 1 };
}

// ── L'HTML: anteprima, stampa e Word ────────────────────────────────────────
export interface OpzioniHtml {
  /** "word" = HTML che Word apre come documento (.doc): niente flex, misure in pt, namespace Office. */
  formato?: "stampa" | "word";
  splitPayment?: boolean;
  /**
   * Appalto pubblico (default): ritenuta e quinto d'obbligo citano il D.Lgs. 36/2023. Per un
   * committente privato le righe restano, senza articoli di legge.
   */
  pubblico?: boolean;
}

export function htmlLettera(l: LetteraTrasmissione, n: NumeriLettera, azienda: AziendaLettera | null, opzioni: OpzioniHtml = {}): string {
  const word = opzioni.formato === "word";
  const pubblico = opzioni.pubblico !== false;
  // I due colori del verbale, con la stessa regola (coloreMarchioAzienda): il blu di fabbrica non è una scelta dell'azienda.
  const secondario = normalizzaHex(azienda?.coloreSecondario);
  const coloreAzienda = secondario ? normalizzaHex(azienda?.colore) : marchioScelto(azienda?.colore);
  const colore = accentoDocumento({ coloreAzienda });
  const filetto = evidenzaDocumento({ coloreAzienda, secondarioAzienda: secondario });
  const intestazione = azienda ? [
    `<b>${esc(azienda.nome)}</b>`,
    azienda.indirizzo ? esc(azienda.indirizzo) : null,
    [azienda.partitaIva ? `P.IVA ${esc(azienda.partitaIva)}` : null, azienda.codiceFiscale && azienda.codiceFiscale !== azienda.partitaIva ? `C.F. ${esc(azienda.codiceFiscale)}` : null].filter(Boolean).join(" · ") || null,
    azienda.pec ? `PEC: ${esc(azienda.pec)}` : null,
    [azienda.email, azienda.telefono].filter(Boolean).map((x) => esc(x!)).join(" · ") || null,
  ].filter(Boolean).join("<br/>") : "";
  const logo = azienda?.logoUrl && /^https:\/\//.test(azienda.logoUrl)
    ? `<img src="${esc(azienda.logoUrl)}" alt="" style="max-height:${word ? "60pt" : "22mm"};max-width:${word ? "150pt" : "55mm"};" />` : "";

  const riga = (etichetta: string, valore: string, forte = false) =>
    `<tr${forte ? ' class="forte"' : ""}><td>${etichetta}</td><td class="num">${valore}</td></tr>`;

  let quadro = "";
  if (l.mostraQuadro && n.contratto !== null) {
    quadro = `<h2>Quadro economico del contratto</h2><table class="importi">${[
      riga("Importo contrattuale", esc(euroLettera(n.contratto))),
      riga("Contabilità precedenti", esc(euroLettera(n.precedenti))),
      riga("Disponibilità residua prima della presente contabilità", esc(euroLettera(n.residuo ?? 0))),
      riga("Importo della presente contabilità", esc(euroLettera(n.presente)), true),
      // Quanto resta dopo questo SAL: senza, chi legge confonde il residuo di prima con quello di adesso.
      ...(n.eccedenza > 0 ? [] : [riga("Disponibilità residua dopo la presente contabilità", esc(euroLettera(arrotonda((n.residuo ?? 0) - n.presente))))]),
      ...(n.eccedenza > 0 ? [
        riga("Eccedenza rispetto alla disponibilità residua", esc(euroLettera(n.eccedenza)), true),
        riga(pubblico
          ? `Incidenza sull'importo contrattuale (limite del quinto d'obbligo: ${esc(euroLettera(n.quinto ?? 0))})`
          : "Incidenza sull'importo contrattuale", esc(percentoLettera(n.eccedenzaPct ?? 0))),
      ] : []),
    ].join("")}</table>`;
    if (n.eccedenza > 0) {
      quadro += `<p>La presente contabilità supera di <b>${esc(euroLettera(n.eccedenza))}</b> la disponibilità residua del contratto, pari al ${esc(percentoLettera(n.eccedenzaPct ?? 0))} dell'importo contrattuale. ${
        !pubblico
          ? "Si chiede di riconoscere l'eccedenza come lavori in più rispetto al contratto."
          : n.quinto !== null && n.eccedenza <= n.quinto
          ? "L'eccedenza rientra nel quinto d'obbligo (art. 120, comma 9, D.Lgs. 36/2023): se ne chiede il riconoscimento con il relativo atto di modifica del contratto."
          : "L'eccedenza supera il quinto d'obbligo: serve una variante del contratto."
      }</p>`;
    }
  }

  const importi = `<h2>Importo da liquidare</h2><table class="importi">${[
    riga(`Lavori del presente stato di avanzamento`, esc(euroLettera(n.presente))),
    ...(n.ritenuta ? [riga(`Ritenuta di garanzia${n.ritenutaPct ? ` ${esc(percentoLettera(n.ritenutaPct))}` : ""}${pubblico ? " (art. 11, comma 6, D.Lgs. 36/2023)" : ""}`, `− ${esc(euroLettera(n.ritenuta))}`)] : []),
    ...(n.recupero ? [riga(`Recupero dell'anticipazione${n.recuperoPct ? ` ${esc(percentoLettera(n.recuperoPct))}` : ""}`, `− ${esc(euroLettera(n.recupero))}`)] : []),
    ...(n.altre ? [riga(`Altre detrazioni${n.altreNota ? ` (${esc(n.altreNota)})` : ""}`, `− ${esc(euroLettera(n.altre))}`)] : []),
    ...(n.arrotondamento ? [riga("Arrotondamento", `${n.arrotondamento < 0 ? "− " : ""}${esc(euroLettera(Math.abs(n.arrotondamento)))}`)] : []),
    riga("Importo netto da liquidare (IVA esclusa)", esc(euroLettera(n.netto)), true),
  ].join("")}</table>${opzioni.splitPayment ? '<p class="nota">La fattura sarà emessa in scissione dei pagamenti (art. 17-ter D.P.R. 633/1972): l\'IVA è versata direttamente dall\'ente.</p>' : ""}`;

  const allegati = testoVuoto(l.allegati) ? "" : `<div class="allegati"><b>Allegati:</b>${pulito(l.allegati)}</div>`;
  const firma = `<table class="firma"><tr><td></td><td>${esc(l.ruoloFirmatario.trim())}${l.firmatario.trim() ? `<br/><b>${esc(l.firmatario.trim())}</b>` : "<br/><br/>"}</td></tr></table>`;
  const luogoData = [l.luogo.trim(), dataLettera(l.data)].filter(Boolean).join(", ");

  const css = `
    ${word ? "" : "@media screen { body { margin: 0; padding: 14px 18px; } }"}
    ${word ? "@page Section1 { size: 595.3pt 841.9pt; margin: 50pt 56pt 50pt 56pt; } div.Section1 { page: Section1; }" : "@page { size: A4; margin: 16mm 18mm 18mm; }"}
    body { font-family: Helvetica, Arial, sans-serif; font-size: ${word ? "10.5pt" : "10pt"}; line-height: 1.4; color: #111; }
    .testata td { vertical-align: middle; }
    .testata { width: 100%; border-collapse: collapse; border-bottom: 1.5pt solid ${filetto}; margin-bottom: 14pt; }
    .testata .dati { text-align: right; font-size: 8.5pt; line-height: 1.35; color: #333; padding-bottom: 6pt; }
    .destinatario { margin: 4pt 0 14pt 52%; }
    .oggetto { font-weight: bold; margin: 12pt 0; text-align: left; }
    p { margin: 0 0 7pt; text-align: justify; }
    h2 { font-size: 10.5pt; color: ${colore}; margin: 12pt 0 5pt; }
    table.importi { width: 100%; border-collapse: collapse; margin-bottom: 6pt; }
    table.importi td { padding: 3pt 4pt; border-bottom: 0.5pt solid #ddd; }
    table.importi td.num { text-align: right; white-space: nowrap; width: 32%; }
    table.importi tr.forte td { font-weight: bold; background: ${schiarisci(colore, 0.92)}; }
    .nota { font-size: 8.5pt; color: #555; }
    .allegati { margin-top: 10pt; }
    .allegati ol, .allegati ul { margin: 3pt 0 0 0; }
    .fine { break-inside: avoid; page-break-inside: avoid; }
    table.firma { width: 100%; margin-top: 14pt; }
    table.firma td { width: 50%; text-align: center; vertical-align: top; }
  `;
  const corpo = `
    <table class="testata"><tr><td>${logo}</td><td class="dati">${intestazione}</td></tr></table>
    <div class="destinatario">${righe(l.destinatario)}</div>
    ${luogoData ? `<p>${esc(luogoData)}</p>` : ""}
    <p class="oggetto">Oggetto: ${esc(l.oggetto.trim()).replace(/\bn\. (?=\d)/g, "n.&nbsp;")}</p>
    ${pulito(l.apertura)}
    ${quadro}
    ${importi}
    <div class="fine">${pulito(l.chiusura)}
    ${allegati}
    ${firma}</div>`;
  if (word) {
    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(l.oggetto)}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>${css}</style></head><body><div class="Section1">${corpo}</div></body></html>`;
  }
  return `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${esc(l.oggetto)}</title><style>${css}</style></head><body>${corpo}</body></html>`;
}

/** Nome del file: «Lettera SAL 1 - O-0002». */
export function nomeFileLettera(numeroSal: number, codice: string | null): string {
  return `Lettera SAL ${numeroSal}${codice ? ` - ${codice}` : ""}`.replace(/[\\/:*?"<>|]/g, "-");
}

import {nettoSal} from "../_shared/salNetto.ts";
import { detrazioniDelPeriodo, type CertificatoCumulativo } from "../_shared/salDetrazioni.ts";
import { dicituraAllaData } from "../../../shared/fiscale/riferimentiNormativiIva.ts";
import { coloriHtml, piedeSocietarioCss, vesteHtml } from "../_shared/vesteHtml.ts";
import { cssDocumento, pagina, testata } from "../_shared/stileDocumenti.ts";
function escHtml(s: string | null | undefined): string {
  if (!s) return "";
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const parts = d.split("T")[0].split("-");
  if (parts.length !== 3) return d;
  const [y, m, day] = parts;
  return `${day}/${m}/${y}`;
}

/** Meno tipografico e mai «-0,00»: uno zero negativo in un verbale sembra un errore. */
function fmtNumero(n: number): string {
  const v = Math.abs(Number(n)) < 0.005 ? 0 : Number(n);
  return `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("it-IT", { useGrouping: true, minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const fmtEur = (n: number) => `${fmtNumero(n)}\u00a0€`;
/** Una riga di un conto: cosa (già HTML), e quanto. */
const rigaConto = (t: string, v: number, classe = "") => `<tr${classe ? ` class="${classe}"` : ""}><td>${t}</td><td class="num">${fmtEur(v)}</td></tr>`;
/** Nelle colonne della tabella: l'euro è scritto una volta nell'intestazione, e lo zero è un trattino. */
const fmtCella = (n: number | null | undefined) => n == null ? "" : Math.abs(Number(n)) < 0.005 ? "—" : fmtNumero(Number(n));

/** Dettaglio per sottofase di una voce (sal_voci_sottofasi, 10/11/2026): non entra nei totali. */
export interface SalVoceSottofase {
  sottofase_id: string | null;
  posizione: number;
  descrizione: string;
  unita: string | null;
  quantita_contratto: number | null;
  quantita_a_oggi: number | null;
  importo_contrattuale: number | null;
  percentuale_avanzamento: number;
  importo_sal: number | null;
}

interface SalVoce {
  id: string;
  fase_id?: string | null;
  descrizione: string;
  importo_contrattuale: number;
  percentuale_avanzamento: number;
  importo_sal: number;
  note: string | null;
  sal_voci_sottofasi?: SalVoceSottofase[] | null;
}

export interface SalRecord {
  id: string;
  numero_sal: number;
  data_emissione: string;
  stato: string;
  importo_totale: number;
  note: string | null;
  order_id: string;
  company_id: string;
  sal_voci: SalVoce[];
}

interface Order {
  description: string;
  order_code: string | null;
  total_amount: number | null;
  indirizzo_lavori?:string|null;
  work_address?:string|null;
  client_name?:string|null;
  customer?:{first_name:string|null;last_name:string|null;business_name?:string|null;address:string|null;postal_code?:string|null;city?:string|null;province?:string|null;vat_number?:string|null}|null;
}

interface Azienda {
  ragione_sociale: string;
  partita_iva: string | null;
  colore_primario: string | null;
  /** Il colore del marchio scelto in «Brand & Azienda» (coloreMarchioAzienda), se l'anagrafica non ne ha uno. */
  colore_marchio?: string | null;
  /** Il secondario, per numero del SAL, avanzamento, totali e barre. */
  colore_secondario?: string | null;
  logo_url: string | null;
  indirizzo?: string | null;
  citta?: string | null;
  cap?: string | null;
  telefono?: string | null;
  email?: string | null;
}

/**
 * SAL di contratto di una commessa generale (tabella generale_sal): periodo, dati del contratto
 * e lordo → ritenuta → recupero dell'anticipazione → netto. Assente per i SAL di commessa.
 */
export interface ContrattoSal {
  periodo_dal: string | null;
  periodo_al: string | null;
  lordo: number;
  ritenuta_pct: number;
  ritenuta: number;
  recupero_pct: number;
  recupero_anticipazione: number;
  netto: number;
  riferimento_contratto: string | null;
  cig: string | null;
  cup: string | null;
  split_payment: boolean;
  reverse_charge: boolean;
  /** Valore aggiornato del contratto (lavori ribassati + sicurezza + atti): il «resta da eseguire» si misura su questo. */
  valore_contratto?: number | null;
}

function fmtPct(n: number): string {
  return `${Number(n).toLocaleString("it-IT", {maximumFractionDigits:4})}%`;
}

/** Il blocco del contratto sotto la quota nuova: dal lordo al netto da liquidare. */
export function buildContrattoHtml(c: ContrattoSal, daFatturare: number, dataSal: string | null = null): string {
  const n=(v:unknown)=>Number(v);
  if(![c.lordo,c.ritenuta,c.recupero_anticipazione,c.netto].every(v=>Number.isFinite(n(v))))throw new Error("Importi del SAL di contratto non validi");
  if(Math.abs(n(c.lordo)-daFatturare)>0.01)throw new Error("Lordo del SAL di contratto diverso dalla quota nuova: verificare lo storico");
  if(Math.abs(n(c.lordo)-n(c.ritenuta)-n(c.recupero_anticipazione)-n(c.netto))>0.01)throw new Error("Netto del SAL di contratto non coerente");
  // La norma alla data del SAL: dal 1° gennaio 2027 è il Testo unico IVA (D.Lgs. 10/2026).
  const quando=dataSal || new Date();
  const iva=c.split_payment ? dicituraAllaData("split_payment",quando,(n)=>`Fattura in scissione dei pagamenti (${n}): l'IVA è versata dal committente.`,"Fattura in scissione dei pagamenti: l'IVA è versata dal committente.") : c.reverse_charge ? dicituraAllaData("rc_settore_edile_generico",quando,(n)=>`Fattura in inversione contabile (${n}): senza IVA.`,"Fattura in inversione contabile: senza IVA.") : "";
  return `
  <table class="doc-tabella sal-conto">
    <tbody>
      ${rigaConto("Lavori di questo SAL",n(c.lordo),"forte")}
      ${rigaConto(`Ritenuta di garanzia ${fmtPct(c.ritenuta_pct)}`,-n(c.ritenuta),"sotto")}
      ${n(c.recupero_anticipazione)!==0 ? rigaConto(`Recupero dell'anticipazione ${fmtPct(c.recupero_pct)}`,-n(c.recupero_anticipazione),"sotto") : ""}
      ${rigaConto("Netto da liquidare",n(c.netto),"totale")}
    </tbody>
  </table>
  ${iva ? `<p class="nota" style="margin-top:5pt;">${escHtml(iva)}</p>` : ""}`;
}

const STATO_LABELS: Record<string, string> = {
  bozza: "BOZZA",
  emesso: "EMESSO",
  approvato: "APPROVATO",
  firmato: "FIRMATO DAL CLIENTE",
};

/** Cosa dice il verbale di sé accanto allo stato: un verbale emesso aspetta ancora l'approvazione del committente. */
const STATO_NOTE: Record<string, string> = {
  emesso: "in attesa di approvazione",
  approvato: "approvato",
  firmato: "firmato online",
};

/** Il «21/12/2026 alle 10:32» della firma online, nel fuso italiano. */
function dataOraFirma(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const parti = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
  return parti.replace(", ", " alle ");
}

/**
 * Dati in più per il verbale, tutti facoltativi: senza, il documento resta completo.
 * - vociPrecedenti: importo cumulativo di ogni voce nell'ultimo SAL emesso, per
 *   descrizione (le voci di un SAL si ricopiano dal precedente): dice voce per voce
 *   quanto era già maturato e quanto matura con questo SAL.
 * - aliquotaIva: per mostrare IVA e totale della quota nuova.
 * - importoContratto: importo della commessa, per «resta da eseguire».
 * - foto: le foto di cantiere scelte per questo verbale, con un indirizzo già firmato.
 * - allegati: i documenti che accompagnano il verbale, per nome.
 */
export interface SalExtra {
  /** La firma online del committente, se c'è: chi, e quando. */
  firma?: { nome: string | null; il: string } | null;
  /** Il verbale va in firma elettronica avanzata (codice di verifica): il riquadro del committente lo dice al posto della riga per la penna. */
  firmaElettronica?: boolean;
  vociPrecedenti?: Record<string, number> | null;
  fasiPrecedenti?: Record<string, number> | null;
  misurePrecedenti?: Record<string, { quantita: number | null; unita: string | null; importo: number | null }>;
  esisteSalPrecedente?: boolean;
  formato?: "completo" | "periodo" | "sintetico";
  /** % certificata per sottofase nell'ultimo SAL emesso (per sottofase_id). */
  sottofasiPrecedenti?: Record<string, number> | null;
  /** Le sottofasi sotto ogni fase: sì per default, «no» per il verbale breve. */
  dettaglioSottofasi?: boolean;
  aliquotaIva?: number | null;
  importoContratto?: number | null;
  importoVariantiApprovate?: number | null;
  foto?: FotoVerbale[] | null;
  allegati?: string[] | null;
  /** Il certificato di pagamento del SAL (sal_certificati, importi a tutto oggi tranne il netto), se c'è. */
  certificato?: CertificatoPdf | null;
  /** Quello dell'ultimo SAL emesso: da qui le detrazioni del solo periodo, voce per voce. */
  certificatoPrecedente?: CertificatoCumulativo | null;
  /** SAL di contratto: le voci a misura (per id di sal_voci), che non hanno importo di contratto né percentuale. */
  vociAMisura?: Record<string, { quantita: number | null; unita: string | null }> | null;
}

/** Il certificato come sta in sal_certificati (15/11/2026): nel PDF prende il posto della «quota nuova». */
export interface CertificatoPdf {
  lavori_contrattuali: number;
  varianti: number;
  ritenuta_pct: number;
  ritenuta: number;
  recupero_anticipazione: number;
  altre_detrazioni: number;
  altre_detrazioni_nota?: string | null;
  acconti_precedenti: number;
  rinviato?: number | null;
  netto: number;
}

/** Le detrazioni del periodo con le parole del verbale; la nota dice perché c'è un'altra detrazione. */
const VOCE_PERIODO: Record<string, (pct: string, nota: string) => string> = {
  "Ritenuta {pct}% del periodo": (pct) => `ritenuta di garanzia ${pct}%`,
  "Recupero anticipo del periodo": () => "recupero dell'acconto",
  "Altre detrazioni del periodo": (_, nota) => `altre detrazioni${nota}`,
  "Rinviato dal SAL precedente": () => "rinviato dal SAL precedente",
  "Rinviato al prossimo SAL": () => "rinviato al prossimo certificato (arrotondamento)",
  "Conguaglio rispetto ai SAL precedenti": () => "conguaglio rispetto ai SAL precedenti",
};

/**
 * Il certificato di pagamento, come un conto: i lavori, cosa si toglie, il netto, l'IVA e quanto si paga.
 * Senza `periodo` parte dai lavori a tutto oggi; con `periodo` dai lavori di questo SAL e dalle detrazioni nuove.
 */
export function buildCertificatoHtml(c: CertificatoPdf, aliquota: number | null, periodo?: { lavori: number; precedente: CertificatoCumulativo | null; haPrecedente: boolean }): string {
  const n = (v: unknown) => Number(v) || 0;
  const lordo = Math.round((n(c.lavori_contrattuali) + n(c.varianti)) * 100) / 100;
  const atteso = Math.round((lordo - n(c.ritenuta) - n(c.recupero_anticipazione) - n(c.altre_detrazioni) - n(c.acconti_precedenti) - n(c.rinviato)) * 100) / 100;
  if (Math.abs(atteso - n(c.netto)) > 0.01) throw new Error("Certificato di pagamento non coerente: verificare ritenuta, detrazioni e acconti");
  const cumulativo = (x: CertificatoCumulativo | CertificatoPdf): CertificatoCumulativo => ({ ritenuta_pct: n(x.ritenuta_pct), ritenuta: n(x.ritenuta), recupero_anticipazione: n(x.recupero_anticipazione), altre_detrazioni: n(x.altre_detrazioni), rinviato: n(x.rinviato), netto: n(x.netto) });
  const iva = aliquota != null ? Math.round(n(c.netto) * aliquota) / 100 : null;
  const nota = c.altre_detrazioni_nota?.trim() ? ` — ${escHtml(c.altre_detrazioni_nota.trim())}` : "";
  // Le righe a zero non si scrivono: «recupero 0,00 €» fa cercare un acconto che non c'è.
  const detrazioni: Array<[string, number]> = periodo
    ? detrazioniDelPeriodo(periodo.lavori, cumulativo(c), periodo.precedente ? cumulativo(periodo.precedente) : null, periodo.haPrecedente)
      .map((d) => [VOCE_PERIODO[d.chiave]?.(String(d.valori.pct ?? ""), nota) ?? escHtml(d.label), d.amount])
    : ([
      [`ritenuta di garanzia ${fmtPct(n(c.ritenuta_pct))}`, -n(c.ritenuta)],
      ["recupero dell'acconto", -n(c.recupero_anticipazione)],
      [`altre detrazioni${nota}`, -n(c.altre_detrazioni)],
      ["certificati dei SAL precedenti", -n(c.acconti_precedenti)],
      ["rinviato al prossimo certificato (arrotondamento)", -n(c.rinviato)],
    ] as Array<[string, number]>).filter(([, v]) => v !== 0);
  return `
    <table class="doc-tabella sal-conto">
      <tbody>
        ${periodo ? rigaConto("Lavori di questo SAL", periodo.lavori, "forte") : rigaConto("Lavori eseguiti a tutto il presente SAL", lordo, "forte")}
        ${!periodo && n(c.varianti) ? rigaConto("di cui varianti ed extra", n(c.varianti), "sotto") : ""}
        ${detrazioni.length ? `<tr class="capoverso"><td colspan="2">${periodo ? "Detrazioni e conguagli del periodo" : "A dedurre, a tutto oggi"}</td></tr>` : ""}
        ${detrazioni.map(([t, v]) => rigaConto(t, v, "sotto")).join("")}
        ${rigaConto("Netto di questo certificato", n(c.netto), iva != null ? "forte filo" : "totale")}
        ${iva != null ? rigaConto(`IVA ${aliquota!.toLocaleString("it-IT")}%`, iva) + rigaConto("Da pagare con questo SAL<small>, IVA inclusa</small>", Math.round((n(c.netto) + iva) * 100) / 100, "totale") : ""}
      </tbody>
    </table>`;
}

export interface FotoVerbale { url: string; data: string | null; didascalia: string | null }

/** Gli allegati si leggono prima di firmare: stanno sopra le sottoscrizioni, o accanto al conto se sono pochi. */
function allegatiHtml(allegati: string[]): string {
  return allegati.length ? `<div class="sal-allegati"><div class="doc-sezione">Allegati al verbale</div><ol>${allegati.map((a) => `<li>${escHtml(a)}</li>`).join("")}</ol></div>` : "";
}

/** Le foto scelte per il verbale: una pagina a sé, dopo le firme. */
function fotoHtml(foto: FotoVerbale[]): string {
  if (!foto.length) return "";
  return `<div class="sal-foto"><div class="doc-sezione">Documentazione fotografica</div><div class="griglia">${foto.map((f, i) => `
    <figure>
      <img src="${escHtml(f.url)}" alt="Foto ${i + 1}" />
      <figcaption class="nota">${[`Foto ${i + 1}`, f.data ? fmtDate(f.data) : null, f.didascalia ? escHtml(f.didascalia) : null].filter(Boolean).join(" · ")}</figcaption>
    </figure>`).join("")}</div></div>`;
}

export const chiaveVoce = (d: string | null | undefined) => (d ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Margini del foglio dello stile unico, in punti; la larghezza utile in mm serve alla veste. */
const MARGINE_LATERALE_MM = (pagina.margineLaterale * 25.4) / 72;

const arrotonda = (n: number, cifre = 2) => Math.round(n * 10 ** cifre) / 10 ** cifre;
const presente = (n: number | null | undefined): n is number => n != null && Number.isFinite(Number(n));

/** Una volta sola, accanto all'intestazione: prima il simbolo dell'euro si ripeteva in ogni cella. */
const UNITA_TABELLA = `<span class="unita"> · importi in euro</span>`;

function tabellaDelPeriodo(voci: SalVoce[], previous: number, quota: number, extra: SalExtra) {
  const sintetico = extra.formato === "sintetico";
  const primo = previous === 0 && !extra.esisteSalPrecedente && !extra.vociPrecedenti;
  const fasi = voci.map(voce => {
    const perId = voce.fase_id ? extra.fasiPrecedenti?.[voce.fase_id] : undefined;
    const perNome = extra.vociPrecedenti?.[chiaveVoce(voce.descrizione)];
    return { voce, prima: perId ?? perNome };
  });
  const quadratura = arrotonda(fasi.reduce((somma, f) => somma + Number(f.prima ?? 0), 0));
  const calcolabile = primo || (!!extra.vociPrecedenti && Math.abs(quadratura - previous) <= 0.01);
  let dettagliMancanti = false;
  const euro = (n: number | null) => n === null ? "—" : fmtNumero(n);
  const rows = fasi.map(({ voce, prima }, i) => {
    const importo = calcolabile ? arrotonda(Number(voce.importo_sal) - Number(prima ?? 0)) : null;
    const nuovaFase = primo || (calcolabile && !!voce.fase_id && prima === undefined);
    const dettagli = sintetico ? [] : [...(voce.sal_voci_sottofasi ?? [])].sort((a, b) => a.posizione - b.posizione)
      .filter(d => d.descrizione?.trim())
      .map(d => {
        const primaMisura = d.sottofase_id ? extra.misurePrecedenti?.[d.sottofase_id] : undefined;
        const qPrima = primaMisura?.unita === d.unita && presente(primaMisura?.quantita) ? primaMisura.quantita : null;
        const quantita = presente(d.quantita_a_oggi) && (nuovaFase || qPrima !== null)
          ? arrotonda(Number(d.quantita_a_oggi) - Number(qPrima ?? 0), 3) : null;
        const importoVoce = presente(d.importo_sal) && (nuovaFase || presente(primaMisura?.importo))
          ? arrotonda(Number(d.importo_sal) - Number(primaMisura?.importo ?? 0)) : null;
        return { d, quantita, importo: importoVoce };
      }).filter(d => d.quantita !== 0 || d.importo !== 0);
    if (importo === 0 && !dettagli.length) return "";
    dettagliMancanti ||= dettagli.some(d => d.quantita === null || d.importo === null);
    const righe = dettagli.map(({ d, quantita, importo }) => `
      <tr class="riga-sottofase">
        <td></td><td class="voce">${escHtml(d.descrizione)}</td>
        <td class="num">${quantita === null ? "—" : `<span class="qta">${quantita.toLocaleString("it-IT", { maximumFractionDigits: 3 })}${d.unita ? ` ${escHtml(d.unita)}` : ""}</span>`}</td>
        <td class="num quota">${euro(importo)}</td>
      </tr>`).join("");
    return `<tr class="riga-fase${dettagli.length ? "" : " sola"}">
      <td class="num">${i + 1}</td>
      <td class="voce">${escHtml(voce.descrizione)}${voce.note ? `<div class="nota">${escHtml(voce.note)}</div>` : ""}</td>
      ${sintetico ? "" : "<td></td>"}<td class="num">${euro(importo)}</td>
    </tr>${righe}`;
  }).join("");
  const celle = sintetico ? 3 : 4;
  return `<table class="doc-tabella sal-lavorazioni">
    <thead><tr><th style="width:23pt;text-align:center;">N.</th><th>Voce / lavorazione${UNITA_TABELLA}</th>
      ${sintetico ? "" : '<th style="width:110pt;text-align:right;">Quantità del periodo</th>'}
      <th style="width:128pt;text-align:right;">Importo di questo SAL</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="${celle}">Nessuna lavorazione aggiuntiva nel periodo.</td></tr>`}
      <tr class="totale"><td></td><td colspan="${celle - 2}">TOTALE DEL PERIODO</td><td class="num">${fmtNumero(quota)}</td></tr></tbody>
  </table>${!calcolabile || dettagliMancanti ? '<p class="nota" style="margin-bottom:10pt;">Il trattino indica un dato del periodo che non è ricostruibile per quella voce. Il totale è calcolato dai verbali registrati.</p>' : ""}`;
}

export function buildSalHtml(sal: SalRecord, order: Order | null, azienda: Azienda, signatureUrl?: string | null, brandFooter?: string, previous=0, contratto: ContrattoSal | null = null, extra: SalExtra = {}): string {
  // L'accento dello stile unico (10/11/2026): il colore della veste, poi quello dell'azienda, poi il predefinito.
  const { accento: colore, evidenza } = coloriHtml(sal.company_id, azienda);
  const voci: SalVoce[] = sal.sal_voci || [];
  if(!voci.length || voci.some(v=>!v.descrizione?.trim() || !Number.isFinite(Number(v.importo_sal)) || Number(v.importo_sal)<0 || !Number.isFinite(Number(v.importo_contrattuale)) || Number(v.importo_contrattuale)<0 || !Number.isFinite(Number(v.percentuale_avanzamento)) || Number(v.percentuale_avanzamento)<0 || Number(v.percentuale_avanzamento)>100 || Math.floor((Math.round(Number(v.importo_contrattuale)*100)*Math.round(Number(v.percentuale_avanzamento)*100)+5_000)/10_000)!==Math.round(Number(v.importo_sal)*100)))throw new Error("Voci SAL incomplete o non valide");
  if(!["bozza","emesso","approvato","firmato"].includes(sal.stato)||!Number.isInteger(sal.numero_sal)||sal.numero_sal<1)throw new Error("Stato o numerazione SAL non validi");
  const totaleContrattuale = voci.reduce((s, v) => s + Number(v.importo_contrattuale), 0);
  const totaleSal = Math.round(voci.reduce((s,v)=>s+Math.round(Number(v.importo_sal)*100),0))/100;
  if(!Number.isFinite(Number(sal.importo_totale)) || Math.abs(totaleSal-Number(sal.importo_totale))>0.01 || !Number.isFinite(previous))throw new Error("Totale SAL non coerente: verificare voci e storico");
  const economic=nettoSal(totaleSal,previous);
  const soloPeriodo = extra.formato === "periodo" || extra.formato === "sintetico";
  const formatoTitolo = extra.formato === "sintetico" ? "Sintetico" : "Solo periodo";
  const contrattoHtml=contratto ? buildContrattoHtml(contratto,economic.daFatturare,sal.data_emissione ?? null) : "";
  const datiContratto=contratto ? [contratto.riferimento_contratto && (/^\s*contratto\b/i.test(contratto.riferimento_contratto) ? contratto.riferimento_contratto : `Contratto ${contratto.riferimento_contratto}`), contratto.cig && `CIG ${contratto.cig}`, contratto.cup && `CUP ${contratto.cup}`].filter(Boolean).join(" · ") : "";
  const periodo=contratto?.periodo_al ? `Lavori ${contratto.periodo_dal ? `dal ${fmtDate(contratto.periodo_dal)} ` : ""}al ${fmtDate(contratto.periodo_al)}` : "";
  const percMedia = totaleContrattuale > 0 ? (totaleSal / totaleContrattuale) * 100 : 0;
  // Le voci a misura si contano in quantità: niente importo di contratto, niente percentuale. Se ce n'è
  // anche una sola, il totale «contratto» e la percentuale media della tabella non vogliono dire niente.
  const aMisura = (v: SalVoce) => extra.vociAMisura?.[v.id] ?? null;
  const conMisure = voci.some((v) => aMisura(v) !== null);
  const pct = (n: number) => `${n.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;

  const indirizzo = [azienda.indirizzo, azienda.cap, azienda.citta].filter(Boolean).join(", ");
  // Il committente come lo intesta un documento: il nome scritto sulla commessa, poi la ragione sociale,
  // poi la persona. «Marco Rossi» al posto di «Edil Costruzioni Rossi S.r.l.» non è il committente.
  const cu=order?.customer;
  const cliente=order?.client_name?.trim() || cu?.business_name?.trim() || [cu?.first_name,cu?.last_name].filter(Boolean).join(" ");
  const cittaCliente=[cu?.postal_code,cu?.city,cu?.province ? `(${cu.province})` : null].filter(Boolean).join(" ");
  const recapitoCliente=[[cu?.address,cittaCliente].filter(Boolean).join(", "),cu?.vat_number ? `P.IVA ${cu.vat_number}` : null].filter(Boolean).join(" · ");
  const indirizzoCantiere=order?.indirizzo_lavori || order?.work_address;

  // Voce per voce: già maturato col SAL precedente e quota di questo SAL.
  const prec = extra.vociPrecedenti ?? null;
  const conPrecedente = !!prec && previous > 0;
  const righe = voci.map((v) => {
    const cum = Number(v.importo_sal);
    const contr = Number(v.importo_contrattuale);
    const prima = (v.fase_id && extra.fasiPrecedenti?.[v.fase_id]) ?? prec?.[chiaveVoce(v.descrizione)] ?? 0;
    const p = conPrecedente ? Math.min(Number(prima), cum) : 0;
    return { v, cum, contr, p, pPct: contr > 0 ? (p / contr) * 100 : 0, quota: Math.round((cum - p) * 100) / 100 };
  });
  // Se le voci non coprono il precedente (voci rinominate), il periodo per voce non è affidabile: si mostra solo il cumulativo.
  const sommaPrec = Math.round(righe.reduce((s, r) => s + r.p, 0) * 100) / 100;
  const perVoceAffidabile = conPrecedente && Math.abs(sommaPrec - previous) <= 0.01;

  // La colonna «Voce» prende tutto quello che resta (10/11/2026): le altre hanno larghezze strette e numeri su una riga
  // sola. Prima, con tutte le colonne, alla voce restavano un centinaio di pixel e «overflow-wrap:anywhere» spezzava
  // le parole a metà («Impermeabiliz zazione»).
  const fmtQ = (n: number | null | undefined) => n == null ? "" : Number(n).toLocaleString("it-IT", { maximumFractionDigits: 3 });
  const precSotto = extra.sottofasiPrecedenti ?? {};
  // Le sottofasi sotto la loro fase, rientrate e in corpo più piccolo. Solo dettaglio: i totali restano delle fasi.
  const righeSottofasi = (v: SalVoce) => extra.dettaglioSottofasi === false ? "" : [...(v.sal_voci_sottofasi ?? [])]
    .filter((d) => d.descrizione?.trim() && Number.isFinite(Number(d.percentuale_avanzamento)))
    .sort((a, b) => a.posizione - b.posizione)
    .map((d) => {
      const imp = d.importo_contrattuale != null && Number.isFinite(Number(d.importo_contrattuale)) ? Number(d.importo_contrattuale) : null;
      const cum = imp != null ? Number(d.importo_sal) || 0 : null;
      const pPct = d.sottofase_id != null && precSotto[d.sottofase_id] != null ? Number(precSotto[d.sottofase_id]) : null;
      // L'importo certificato col SAL prima: rifarlo sulla percentuale cambiava il passato se il contratto della voce è cambiato dopo.
      const salvato = d.sottofase_id != null ? extra.misurePrecedenti?.[d.sottofase_id]?.importo : null;
      const pImp = imp == null || pPct == null ? null : salvato != null ? Number(salvato) : Math.round(imp * pPct) / 100;
      const quota = cum != null && pImp != null ? Math.round((cum - pImp) * 100) / 100 : null;
      const qta = d.quantita_contratto
        ? `<span class="qta">${fmtQ(d.quantita_a_oggi) || "—"} su ${fmtQ(d.quantita_contratto)}${d.unita ? ` ${escHtml(d.unita)}` : ""}</span>`
        : "";
      // Uno zero si legge come un trattino: le righe ferme non fanno rumore, quelle che si muovono saltano all'occhio.
      const muove = quota != null ? Math.abs(quota) >= 0.005 : false;
      return `
    <tr class="riga-sottofase${muove ? " muove" : ""}">
      <td></td>
      <td class="voce"><div class="voce-dettaglio"><span>${escHtml(d.descrizione)}</span>${qta}</div></td>
      <td class="num">${fmtCella(imp)}</td>
      ${perVoceAffidabile ? `<td class="num">${pPct != null ? pct(pPct) : ""}</td>` : ""}
      <td class="num">${pct(Number(d.percentuale_avanzamento))}</td>
      <td class="num">${fmtCella(cum)}</td>
      ${perVoceAffidabile ? `<td class="num">${fmtCella(pImp)}</td><td class="num quota">${fmtCella(quota)}</td>` : ""}
    </tr>`;
    }).join("");
  const th = (t: string, al = "right", w = "", classe = "") => `<th style="text-align:${al};${w ? `width:${w};` : ""}"${classe ? ` class="${classe}"` : ""}>${t}</th>`;
  const conDettaglio = (v: SalVoce) => extra.dettaglioSottofasi !== false && (v.sal_voci_sottofasi?.length ?? 0) > 0;
  const vociHtml = righe.map((r, i) => `
    <tr class="riga-fase${conDettaglio(r.v) ? "" : " sola"}">
      <td class="num">${i + 1}</td>
      <td class="voce">${escHtml(r.v.descrizione)}${r.v.note ? `<div class="nota">${escHtml(r.v.note)}</div>` : ""}</td>
      ${aMisura(r.v) ? `<td class="num" style="color:var(--muted);">a misura</td>
      ${perVoceAffidabile ? `<td></td>` : ""}
      <td class="num">${aMisura(r.v)!.quantita != null ? `${fmtQ(aMisura(r.v)!.quantita)}${aMisura(r.v)!.unita ? ` ${escHtml(aMisura(r.v)!.unita!)}` : ""}` : "—"}</td>` : `<td class="num">${fmtCella(r.contr)}</td>
      ${perVoceAffidabile ? `<td class="num">${pct(r.pPct)}</td>` : ""}
      <td class="num">
        <div class="sal-pct">
          <div class="traccia" style="width:${perVoceAffidabile ? 18 : 32}pt;">
            ${perVoceAffidabile ? `<div class="prima" style="width:${r.pPct}%;"></div>` : ""}
            <div class="ora" style="left:${perVoceAffidabile ? r.pPct : 0}%;width:${Math.max(0, Number(r.v.percentuale_avanzamento) - (perVoceAffidabile ? r.pPct : 0))}%;"></div>
          </div>
          <span>${pct(Number(r.v.percentuale_avanzamento))}</span>
        </div>
      </td>`}
      <td class="num">${fmtCella(r.cum)}</td>
      ${perVoceAffidabile ? `<td class="num">${fmtCella(r.p)}</td><td class="num quota">${fmtCella(r.quota)}</td>` : ""}
    </tr>${righeSottofasi(r.v)}`).join("");

  const statoLabel = STATO_LABELS[sal.stato] || sal.stato.toUpperCase();
  // Il certificato vale solo per i SAL di commessa: quelli di contratto della generale hanno il loro blocco.
  const certificato = !contratto && extra.certificato ? extra.certificato : null;
  const statoOk = ["approvato","firmato"].includes(sal.stato);
  const aliquota = Number.isFinite(Number(extra.aliquotaIva)) && extra.aliquotaIva != null ? Number(extra.aliquotaIva) : null;
  const certificatoHtml = certificato ? buildCertificatoHtml(certificato, aliquota, soloPeriodo ? { lavori: economic.daFatturare, precedente: extra.certificatoPrecedente ?? null, haPrecedente: extra.esisteSalPrecedente ?? previous > 0 } : undefined) : "";
  const ivaQuota = aliquota != null && !contratto?.reverse_charge ? Math.round(economic.daFatturare * aliquota) / 100 : null;
  const contrattoTot = Number(extra.importoContratto) > 0 ? Number(extra.importoContratto) : null;
  // Sulle voci del verbale, non sull'importo della commessa: le varianti approvate entrano come voci e l'importo della commessa non le comprende.
  // SAL di contratto: le voci sono le misure del periodo, non il contratto. Il residuo è sul valore
  // aggiornato del contratto, e se il SAL lo supera si dice di quanto invece di scrivere 0.
  const valoreContratto = contratto?.valore_contratto != null && Number.isFinite(Number(contratto.valore_contratto)) && Number(contratto.valore_contratto) > 0
    ? Number(contratto.valore_contratto) : null;
  // Con voci a misura e senza valore del contratto il residuo non si sa: il riquadro non c'è (vedi sotto).
  const baseResiduo = valoreContratto ?? totaleContrattuale;
  const residuoGrezzo = Math.round((baseResiduo - economic.totale) * 100) / 100;
  const restaDaEseguire = Math.max(0, residuoGrezzo);
  const oltreContratto = valoreContratto !== null && residuoGrezzo < 0 ? -residuoGrezzo : 0;
  const campoSal = (t: string, v: string | null | undefined) => v ? `<div class="campo"><div class="etichetta">${t}</div><div class="valore">${v}</div></div>` : "";
  const parti = [
    campoSal("Committente", cliente ? `${escHtml(cliente)}${recapitoCliente ? `<div class="nota">${escHtml(recapitoCliente)}</div>` : ""}` : null),
    campoSal("Commessa", order ? `${order.order_code ? `${escHtml(order.order_code)} — ` : ""}${escHtml(order.description)}` : null),
    campoSal("Cantiere", indirizzoCantiere ? escHtml(indirizzoCantiere) : null),
    campoSal("Contratto", datiContratto ? escHtml(datiContratto) : contrattoTot != null ? `Importo dei lavori ${fmtEur(contrattoTot)}${extra.importoVariantiApprovate ? `<div class="nota">incluse varianti approvate ${fmtEur(extra.importoVariantiApprovate)}</div>` : ""}` : null),
  ].filter(Boolean);
  // La veste propria (Vulcano): logo grande, piè in EB Garamond su ogni foglio. Larghezza utile: A4 meno i margini laterali.
  const veste = vesteHtml(sal.company_id, 210 - 2 * MARGINE_LATERALE_MM);
  const riferimento = [`SAL n. ${sal.numero_sal} del ${fmtDate(sal.data_emissione)}`, order?.order_code, brandFooter || "Edilizia in Cloud"].filter(Boolean).join(" · ");
  // Il piè dello stile unico per chi non ha una veste: i dati societari, che con il logo non stanno più nella testata.
  const piede = veste.attiva ? "" : piedeSocietarioCss([
    [azienda.ragione_sociale, azienda.partita_iva ? `P.IVA ${azienda.partita_iva}` : ""].filter(Boolean).join(" — "),
    [indirizzo, azienda.telefono ? `Tel. ${azienda.telefono}` : "", azienda.email ?? ""].filter(Boolean).join(" · "),
    // Su ogni foglio: un verbale di tre pagine si stacca, e la riga da sola finiva in un foglio bianco.
    riferimento,
  ]);
  const baseAvanzamento = valoreContratto !== null ? `su ${fmtEur(valoreContratto)} di valore aggiornato del contratto` : `su ${fmtEur(totaleContrattuale)} di voci del contratto`;
  const avanzamentoHtml = soloPeriodo || (conMisure && valoreContratto === null) ? "" : (oltreContratto > 0 || baseResiduo <= 0) ? `<div class="sal-avanz">
      <div class="doc-sezione">${oltreContratto > 0 ? "Oltre il valore del contratto" : "Resta da eseguire"}</div>
      <div class="p">${fmtEur(oltreContratto > 0 ? oltreContratto : restaDaEseguire)}</div>
      <div class="nota">${baseAvanzamento}</div>
    </div>` : (() => {
      const quota = (v: number) => Math.min(100, Math.max(0, (v / baseResiduo) * 100));
      const pPrec = quota(economic.precedente), pNuova = Math.min(100 - pPrec, quota(Math.max(0, economic.daFatturare)));
      const voceLegenda = (classe: string, nome: string, importo: number, percentuale: number) => `<div><i class="${classe}"></i>${nome} <b>${fmtEur(importo)}</b> <em>${pct(percentuale)}</em></div>`;
      return `<div class="sal-avanz">
      <div class="doc-sezione">Avanzamento del contratto</div>
      <div class="p">${pct(quota(economic.totale))}<small>eseguito a tutto il presente SAL</small></div>
      <div class="sal-barra"><span class="prima" style="width:${pPrec}%;"></span><span class="ora" style="width:${pNuova}%;"></span></div>
      <div class="sal-legenda">
        ${economic.precedente ? voceLegenda("prima", "SAL precedenti", economic.precedente, pPrec) : ""}
        ${voceLegenda("ora", "Questo SAL", economic.daFatturare, quota(economic.daFatturare))}
        ${voceLegenda("resta", "Resta da eseguire", restaDaEseguire, quota(restaDaEseguire))}
      </div>
      <div class="nota" style="margin-top:3pt;">${baseAvanzamento}</div>
    </div>`;
    })();
  // Una nota di poche righe sta accanto al conto dove l'avanzamento non c'è, o insieme alle firme: così non restano da sole in un foglio.
  const notaBreve = !!sal.note && sal.note.trim().length <= 420 && sal.note.trim().split("\n").length <= 8;
  const notaAccanto = notaBreve && !avanzamentoHtml;
  const allegati = (extra.allegati ?? []).filter((a) => a?.trim());
  const allegatiAccanto = !avanzamentoHtml && allegati.length <= 5 && allegati.join("").length <= 260;
  const notaHtml = sal.note?.trim() ? `<div class="sal-nota-verbale${notaBreve ? " breve" : ""}">
    <div class="doc-sezione">Note</div>
    <div class="sal-note">${escHtml(sal.note.trim())}</div></div>` : "";
  const logo = azienda.logo_url
    ? `<img src="${escHtml(azienda.logo_url)}" alt="Logo" style="${veste.stileLogo ?? `height:${testata.logoAltezza}pt;width:auto;max-width:${testata.logoLarghezzaMax}pt;`}" />`
    : `<div class="ragione">${escHtml(azienda.ragione_sociale)}</div>`;

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <title>SAL n. ${sal.numero_sal}${order?.order_code ? ` · ${escHtml(order.order_code)}` : ""}${soloPeriodo ? ` · ${formatoTitolo}` : ""}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Helvetica, "Helvetica Neue", Arial, sans-serif; font-size: ${pagina.corpo}pt; line-height: ${pagina.interlinea}; color: var(--ink); background: white; }
    @page { size: A4; margin: ${pagina.margineAlto}pt ${pagina.margineLaterale}pt; }
    @media print { body { margin: 0; } }
    .page { max-width: 794px; margin: 0 auto; padding: 28px 30px; }
    @media print { .page { padding: 0; max-width: none; } }
    table { width:100%; border-collapse:collapse; } td { overflow-wrap:break-word; word-break:normal; hyphens:manual; vertical-align:top; } thead { display:table-header-group; } tr { break-inside:avoid; }
    td.voce { min-width: 140px; }
    a { overflow-wrap:anywhere; }
    .nota { font-size: ${pagina.nota}pt; color: var(--muted); }
    table.doc-tabella tr.forte td { font-weight: 700; }
    table.doc-tabella td.num { font-variant-numeric: tabular-nums; }
    .riferimenti { margin-top: 12pt; font-size: 6.5pt; color: var(--muted); break-before: avoid; }
    ${cssDocumento(colore, evidenza)}
    /* Un pelo di margine a destra: in stampa il bordo dell'ultimo riquadro cadeva sul taglio del foglio. */
    @media print { .page { padding-right: 1px; } }
    .doc-sezione { break-after: avoid; }
    .page {
      --sal-colonna: #f4f6fa;
      --sal-colonna: color-mix(in srgb, var(--accent) 6%, white);
      --sal-tinta: #e8eef7;
      --sal-tinta: color-mix(in srgb, var(--accent) 10%, white);
      --sal-accento-scuro: #243c63;
      --sal-accento-scuro: color-mix(in srgb, var(--accent) 60%, var(--ink));
      --sal-filo: #c9d0da;
    }

    /* Testata e dati della commessa */
    .sal-testa { display:flex; justify-content:space-between; align-items:flex-end; gap:16pt; padding-bottom:10pt; margin-bottom:8pt; border-bottom:1.5pt solid var(--evidenza); }
    .sal-testa .logo { flex-shrink:0; }
    .sal-testa .logo img { display:block; object-fit:contain; object-position:left center; }
    .sal-testa .ragione { font-size:15pt; font-weight:700; letter-spacing:-.2pt; color:var(--ink); }
    .sal-testa-dx { text-align:right; }
    .sal-kicker { font-size:7pt; text-transform:uppercase; letter-spacing:1.1pt; color:var(--muted); font-weight:700; }
    .sal-numero { font-size:22pt; font-weight:700; line-height:1.1; color:var(--evidenza); margin-top:2pt; letter-spacing:-.4pt; }
    .sal-data { font-size:8.5pt; color:var(--muted); margin:2pt 0 5pt; }
    .sal-parti { display:grid; grid-template-columns:1fr 1fr; column-gap:26pt; margin-bottom:10pt; }
    .sal-parti.tre { grid-template-columns:1fr 1.25fr 1fr; column-gap:18pt; }
    .sal-parti .campo { padding:6pt 0 6pt; border-bottom:.5pt solid var(--line); break-inside:avoid; }
    .sal-parti .etichetta { font-size:6.6pt; text-transform:uppercase; letter-spacing:.8pt; color:var(--muted); font-weight:700; }
    .sal-parti .valore { font-size:9.5pt; margin-top:2pt; color:var(--ink); }

    /* Lavorazioni: righe bianche, il colore sta solo nella colonna di questo SAL e nelle barrette */
    table.sal-lavorazioni { margin-bottom:6pt; }
    table.sal-lavorazioni th { background:transparent; color:var(--muted); border-top:.75pt solid var(--ink); border-bottom:.75pt solid var(--ink); font-size:6.6pt; letter-spacing:.4pt; line-height:1.3; padding:5pt 4pt; vertical-align:bottom; }
    table.sal-lavorazioni th .unita { font-weight:400; text-transform:none; letter-spacing:0; }
    table.sal-lavorazioni td { padding:4pt 4pt; border-bottom:0; }
    table.sal-lavorazioni td:first-child { text-align:center; color:var(--muted); }
    table.sal-lavorazioni tr.riga-fase td { font-weight:700; border-top:.5pt solid var(--sal-filo); }
    table.sal-lavorazioni tbody tr:first-child td { border-top:0; }
    table.sal-lavorazioni tr.riga-fase td:first-child, table.sal-lavorazioni tr.riga-fase .nota { font-weight:400; }
    table.sal-lavorazioni tr.riga-fase .nota { margin-top:1pt; }
    table.sal-lavorazioni tr.riga-sottofase td { font-size:${pagina.corpo - 1}pt; padding-top:2.5pt; padding-bottom:3pt; color:#4b5563; border-top:.5pt solid #eef0f4; }
    table.sal-lavorazioni tr.riga-fase + tr.riga-sottofase td { border-top:0; }
    table.sal-lavorazioni tr.riga-sottofase td.voce { padding-left:12pt; }
    /* La misura segue la descrizione: a fianco, in un'etichetta sua, mandava a capo quasi ogni riga. */
    .sal-lavorazioni .voce-dettaglio span:first-child { margin-right:6pt; }
    .sal-lavorazioni .voce-dettaglio .qta { display:inline-block; color:var(--muted); }
    .sal-lavorazioni .qta { white-space:nowrap; font-variant-numeric:tabular-nums; }
    table.sal-lavorazioni.con-confronto th.quota, table.sal-lavorazioni.con-confronto td.quota, table.sal-lavorazioni.con-confronto tr.totale td:last-child { background:var(--sal-colonna); color:var(--sal-accento-scuro); }
    table.sal-lavorazioni tr.riga-sottofase.muove td.quota { font-weight:700; }
    table.sal-lavorazioni tr.totale td { color:var(--ink); border-top:.75pt solid var(--ink); border-bottom:.75pt solid var(--ink); padding-top:6pt; padding-bottom:6pt; }
    .sal-pct { display:flex; align-items:center; gap:4pt; justify-content:flex-end; }
    .sal-pct .traccia { position:relative; height:4pt; flex-shrink:0; background:var(--line); border-radius:2pt; overflow:hidden; }
    .sal-pct .traccia div { position:absolute; top:0; bottom:0; left:0; }
    .sal-pct .prima { background:#9aa3b0; }
    .sal-pct .ora { background:var(--evidenza); }
    .sal-pct span { min-width:24pt; text-align:right; }
    /* Il totale non apre un foglio da solo e una fase non resta in fondo senza le sue sottofasi. Vale solo tra righe dello
       stesso tbody: per questo il totale non sta in un tfoot, che in stampa si ripeterebbe anche su ogni foglio. */
    table.sal-lavorazioni tr.totale { break-before:avoid; }
    table.sal-lavorazioni tr.riga-fase:not(.sola) { break-after:avoid; }

    /* Il conto e l'avanzamento, fianco a fianco sotto due titoli uguali */
    .sal-riepilogo { display:flex; gap:24pt; align-items:flex-start; margin-bottom:8pt; break-inside:avoid; }
    .sal-riepilogo .doc-sezione { margin-top:10pt; margin-bottom:2pt; }
    .sal-col-conto { flex:1.5; min-width:0; }
    .sal-riepilogo.solo .sal-col-conto { flex:0 0 60%; margin-left:auto; }
    .sal-accanto { flex:1; min-width:0; }
    .sal-accanto .sal-note, .sal-accanto .sal-allegati ol { margin-top:6pt; }
    table.sal-conto td { padding:4pt 4pt; border-bottom:0; }
    table.sal-conto tr.forte td { padding-top:5pt; }
    table.sal-conto tr.sotto td { padding-top:2pt; padding-bottom:2pt; color:#4b5563; }
    table.sal-conto tr.sotto td:first-child { padding-left:14pt; }
    table.sal-conto tr.capoverso td { font-size:${pagina.nota}pt; color:var(--muted); padding-top:4pt; padding-bottom:1pt; }
    table.sal-conto tr.filo td { border-top:.5pt solid var(--sal-filo); }
    table.sal-conto tr.sotto + tr.forte td, table.sal-conto tr.sotto + tr.totale td { border-top:.5pt solid var(--sal-filo); }
    table.sal-conto tr.totale td { background:var(--sal-tinta); color:var(--sal-accento-scuro); border-top:1.5pt solid var(--evidenza); font-size:10.5pt; padding:6pt 6pt; }
    table.sal-conto tbody tr:first-child td { border-top:0; }
    table.sal-conto tr.totale small { font-size:${pagina.nota}pt; font-weight:400; }
    .sal-avanz { flex:1; min-width:0; }
    .sal-avanz .p { font-size:18pt; font-weight:700; color:var(--evidenza); line-height:1.1; margin-top:6pt; }
    .sal-avanz .p small { font-size:8pt; font-weight:400; color:var(--muted); margin-left:4pt; }
    .sal-barra { display:flex; height:6pt; border-radius:3pt; overflow:hidden; background:var(--line); margin:7pt 0 6pt; }
    .sal-barra .prima, .sal-legenda .prima { background:#9aa3b0; }
    .sal-barra .ora, .sal-legenda .ora { background:var(--evidenza); }
    .sal-legenda .resta { background:var(--line); }
    .sal-legenda > div { display:flex; align-items:baseline; gap:4pt; font-size:8pt; color:var(--muted); padding:1.5pt 0; }
    .sal-legenda i { width:6pt; height:6pt; border-radius:1.5pt; flex-shrink:0; }
    .sal-legenda b { margin-left:auto; color:var(--ink); font-weight:600; font-variant-numeric:tabular-nums; }
    .sal-legenda em { font-style:normal; min-width:28pt; text-align:right; font-variant-numeric:tabular-nums; }

    /* Note, firme, allegati */
    .sal-nota-verbale.breve { break-inside:avoid; }
    .sal-note { white-space:pre-wrap; color:var(--ink); orphans:3; widows:3; }
    .sal-firme, .sal-chiusura, .sal-fine { break-inside:avoid; }
    .sal-firme > p { margin-bottom:7pt; }
    .sal-firme-riga { display:flex; gap:14pt; }
    .sal-firma { flex:1; min-width:0; border:.75pt solid var(--line); border-radius:4pt; padding:8pt 10pt 7pt; min-height:74pt; }
    .sal-firma .ruolo { font-size:6.6pt; text-transform:uppercase; letter-spacing:.8pt; font-weight:700; color:var(--muted); }
    .sal-firma .spazio { height:27pt; border-bottom:.5pt solid var(--ink); }
    .sal-firma .spazio + .nota { margin-top:2pt; }
    .sal-firma .luogo { height:13pt; border-bottom:.5pt solid var(--line); }
    .sal-firma .luogo + .nota { margin-top:2pt; }
    .sal-allegati ol { margin:0 0 6pt 14pt; line-height:1.6; }
    .sal-foto { break-before:page; }
    .sal-foto .griglia { display:grid; grid-template-columns:repeat(2,1fr); gap:9pt; margin-top:7pt; }
    .sal-foto figure { margin:0; break-inside:avoid; }
    .sal-foto img { width:100%; height:135pt; object-fit:cover; border-radius:3pt; border:.75pt solid var(--line); display:block; }
    .sal-foto figcaption { margin-top:2pt; }
    .sal-sintetico table.sal-lavorazioni td { padding-top:3.5pt; padding-bottom:3.5pt; }
    .sal-sintetico .sal-firma { min-height:70pt; }
    .sal-sintetico .sal-firma .spazio { height:24pt; }
    .doc-etichetta.attesa { color: var(--accent); }
    .sal-numero { white-space:nowrap; }

    /* L'anteprima sul telefono: blocchi uno sotto l'altro, la tabella scorre di lato con la voce ferma. In stampa resta il foglio. */
    @media screen and (max-width:640px) {
      .sal-testa { flex-direction:column; align-items:flex-start; gap:8pt; }
      .sal-testa-dx { text-align:left; }
      .sal-parti, .sal-parti.tre { grid-template-columns:1fr; }
      table.sal-lavorazioni { display:block; overflow-x:auto; }
      table.sal-lavorazioni tr > :nth-child(2):not([colspan]) { position:sticky; left:0; z-index:1; background:white; min-width:120px; }
      .sal-riepilogo { flex-direction:column; align-items:stretch; gap:0; }
      .sal-riepilogo > div, .sal-riepilogo.solo .sal-col-conto { flex:none; margin-left:0; }
      .sal-firme-riga { flex-direction:column; gap:8pt; }
      .sal-foto .griglia { grid-template-columns:1fr; }
    }${piede}${veste.css}
  </style>
</head>
<body>
${veste.apri}<div class="page${extra.formato === "sintetico" ? " sal-sintetico" : ""}">

  <!-- Testata: marchio a sinistra, numero del SAL in grande a destra, filetto d'accento -->
  <div class="sal-testa">
    <div class="logo">${logo}</div>
    <div class="sal-testa-dx">
      <div class="sal-kicker">Verbale di stato avanzamento lavori</div>
      <div class="sal-numero">SAL n. ${sal.numero_sal}</div>
      <div class="sal-data">${sal.stato === "bozza" ? "Bozza del" : "Emesso il"} ${fmtDate(sal.data_emissione)}${periodo ? ` · ${periodo}` : ""}${soloPeriodo ? ` · ${formatoTitolo}` : ""}</div>
      <span class="doc-etichetta${statoOk ? " ok" : sal.stato === "emesso" ? " attesa" : ""}">${statoLabel}${STATO_NOTE[sal.stato] && sal.stato !== "firmato" ? ` · ${STATO_NOTE[sal.stato]}` : ""}</span>
    </div>
  </div>

  <!-- Dati della commessa -->
  <div class="sal-parti${parti.length === 3 ? " tre" : ""}">
    ${parti.join("\n    ")}
  </div>

  <!-- Voci -->
  ${soloPeriodo ? tabellaDelPeriodo(voci, previous, economic.daFatturare, extra) : `
  <table class="doc-tabella sal-lavorazioni${perVoceAffidabile ? " con-confronto" : ""}">
    <thead>
      <tr>
        ${th("N.", "center", "22px")}${th(`Voce / lavorazione${UNITA_TABELLA}`, "left")}${th("Importo contratto", "right", "66px")}
        ${perVoceAffidabile ? th("% prec.", "right", "37px") : ""}${perVoceAffidabile ? th(conMisure ? "% o quantità" : "% a oggi", "right", "68px") : th(conMisure ? "Avanzamento o quantità" : "Avanzamento", "right", "88px")}${th("A tutto il SAL", "right", "66px")}
        ${perVoceAffidabile ? th("Precedente", "right", "66px") + th("Questo SAL", "right", "68px", "quota") : ""}
      </tr>
    </thead>
    <tbody>${vociHtml}
      <tr class="totale">
        <td></td><td>TOTALE</td>
        <td class="num">${conMisure ? "" : fmtNumero(totaleContrattuale)}</td>
        ${perVoceAffidabile ? `<td></td>` : ""}
        <td class="num">${conMisure ? "" : pct(percMedia)}</td>
        <td class="num">${fmtNumero(totaleSal)}</td>
        ${perVoceAffidabile ? `<td class="num">${fmtNumero(sommaPrec)}</td><td class="num">${fmtNumero(economic.daFatturare)}</td>` : ""}
      </tr>
    </tbody>
  </table>
  ${perVoceAffidabile && !avanzamentoHtml.includes("sal-legenda") ? `<p class="nota">Barra: in grigio l'avanzamento dei SAL precedenti, a colore quello maturato con questo SAL.</p>` : ""}`}

  <!-- Note ed elenchi lunghi prima del conto: possono dividersi tra due fogli, il conto con le firme no -->
  ${notaHtml && !notaBreve ? notaHtml : ""}
  ${!allegatiAccanto && allegati.length > 8 ? allegatiHtml(allegati) : ""}

  <!-- Il conto e le firme sullo stesso foglio: chi firma ha l'importo sotto gli occhi -->
  <div class="sal-fine">
  <div class="sal-riepilogo${avanzamentoHtml ? "" : " solo"}">
    ${notaAccanto || (allegatiAccanto && allegati.length) ? `<div class="sal-accanto">${notaAccanto ? notaHtml : ""}${allegatiAccanto ? allegatiHtml(allegati) : ""}</div>` : ""}
    <div class="sal-col-conto">
      <div class="doc-sezione">${certificato ? "Certificato di pagamento" : "Riepilogo economico"}</div>
      ${contratto ? contrattoHtml : certificato ? certificatoHtml : `<table class="doc-tabella sal-conto">
      <tbody>
        ${soloPeriodo || !economic.precedente ? "" : rigaConto("Lavori eseguiti a tutto il presente SAL", economic.totale) + rigaConto("A dedurre: SAL precedenti", -economic.precedente)}
        ${rigaConto(economic.daFatturare<0 ? "Rettifica da verificare" : "Quota nuova di questo SAL", economic.daFatturare, ivaQuota != null ? "forte filo" : "totale")}
        ${ivaQuota != null ? rigaConto(`IVA ${aliquota!.toLocaleString("it-IT")}%`, ivaQuota) + rigaConto("Totale della quota, IVA inclusa", Math.round((economic.daFatturare + ivaQuota) * 100) / 100, "totale") : ""}
      </tbody>
    </table>`}
    </div>
    ${avanzamentoHtml}
  </div>
  <p class="nota">Importi IVA esclusa salvo dove indicato. Questo documento non è una fattura e non attesta un pagamento.${certificato || contratto ? " La ritenuta di garanzia si restituisce allo svincolo, come da contratto." : " Acconti e fatture già emesse si verificano prima della fatturazione."}</p>
  ${sal.stato === "bozza" ? '<p style="margin-top:6pt;color:var(--warn);font-weight:bold;">BOZZA - Non emessa. Nessun link di approvazione attivo.</p>' : ""}
  <div class="sal-chiusura">
  ${notaBreve && !notaAccanto ? notaHtml : ""}
  ${!allegatiAccanto && allegati.length <= 8 ? allegatiHtml(allegati) : ""}

  <!-- Sottoscrizioni: il testo e i riquadri restano sullo stesso foglio -->
  <div class="sal-firme">
  <div class="doc-sezione">Sottoscrizioni</div>
  <p>
    Il presente stato di avanzamento è redatto sulla base dei lavori eseguiti e verificati in cantiere alla data di emissione. Le parti, sottoscrivendolo, ne riconoscono le quantità e gli importi.
  </p>
  <div class="sal-firme-riga">
    ${["Direttore dei lavori", "L'impresa", "Il committente"].map((ruolo, i) => `
    <div class="sal-firma">
      <div class="ruolo">${ruolo}</div>
      ${i === 2 && extra.firma?.il ? `
      <div style="margin-top:8px;border:.75pt solid var(--ok);border-radius:4pt;padding:6pt 8pt;color:var(--ok);">
        <div style="font-weight:700;">&#10003; Firmato online${extra.firma.nome ? ` da ${escHtml(extra.firma.nome)}` : ""}</div>
        <div class="nota" style="margin-top:2px;color:var(--ok);">${escHtml(dataOraFirma(extra.firma.il))}</div>
      </div>` : i === 2 && extra.firmaElettronica ? `
      <div style="margin-top:8px;border:.75pt dashed var(--accent);border-radius:4pt;padding:6pt 8pt;background:var(--sal-tinta);">
        <div style="font-weight:700;">Firma elettronica avanzata</div>
        <div class="nota" style="margin-top:2px;">Il committente firma dopo la lettura, con il codice di verifica ricevuto via email. In fondo a questo documento si aggiunge il certificato di firma: nome, data, ora e codice di verifica.</div>
      </div>` : i === 2 && signatureUrl ? `
      <div class="nota" style="margin-top:8px;color:var(--accent);">Approvazione online: <a href="${escHtml(signatureUrl)}" style="color:var(--accent);overflow-wrap:anywhere;">${escHtml(signatureUrl)}</a></div>
      <div class="nota" style="margin-top:3px;">Valido 7 giorni dalla generazione</div>` : `
      <div class="spazio"></div>
      <div class="nota">Firma e timbro</div>
      <div class="luogo"></div>
      <div class="nota">Luogo e data</div>`}
    </div>`).join("")}
  </div>
  </div>
  </div>
  </div>

  ${fotoHtml(extra.foto ?? [])}

  ${veste.attiva ? `<!-- Il piè della veste è dell'azienda: il riferimento del verbale resta in fondo al testo -->
  <div class="riferimenti">${escHtml(riferimento)}</div>` : ""}

</div>
${veste.chiudi}</body>
</html>`;
}

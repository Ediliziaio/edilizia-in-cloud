import {nettoSal} from "../_shared/salNetto.ts";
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

function fmtEur(n: number): string {
  return n.toLocaleString("it-IT", {style:"currency",currency:"EUR",useGrouping:true,minimumFractionDigits:2,maximumFractionDigits:2});
}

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
  const riga=(etichetta:string,valore:number,classe="")=>`<tr${classe ? ` class="${classe}"` : ""}><td>${etichetta}</td><td class="num">${fmtEur(valore)}</td></tr>`;
  // La norma alla data del SAL: dal 1° gennaio 2027 è il Testo unico IVA (D.Lgs. 10/2026).
  const quando=dataSal || new Date();
  const iva=c.split_payment ? dicituraAllaData("split_payment",quando,(n)=>`Fattura in scissione dei pagamenti (${n}): l'IVA è versata dal committente.`,"Fattura in scissione dei pagamenti: l'IVA è versata dal committente.") : c.reverse_charge ? dicituraAllaData("rc_settore_edile_generico",quando,(n)=>`Fattura in inversione contabile (${n}): senza IVA.`,"Fattura in inversione contabile: senza IVA.") : "";
  return `
  <table class="doc-tabella" style="margin:0 0 14pt;">
    <tbody>
      ${riga("Lavori di questo SAL",n(c.lordo),"forte")}
      ${riga(`Ritenuta di garanzia ${fmtPct(c.ritenuta_pct)}`,-n(c.ritenuta))}
      ${n(c.recupero_anticipazione)!==0 ? riga(`Recupero dell'anticipazione ${fmtPct(c.recupero_pct)}`,-n(c.recupero_anticipazione)) : ""}
      ${riga("Netto da liquidare",n(c.netto),"totale")}
    </tbody>
  </table>
  ${iva ? `<p class="nota" style="margin:-8pt 0 14pt;">${escHtml(iva)}</p>` : ""}`;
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

/** Il blocco del certificato: dai lavori a tutto oggi al netto da pagare con questo SAL, IVA compresa. */
export function buildCertificatoHtml(c: CertificatoPdf, aliquota: number | null, lavoriPeriodo?: number): string {
  const n = (v: unknown) => Number(v) || 0;
  const lordo = Math.round((n(c.lavori_contrattuali) + n(c.varianti)) * 100) / 100;
  const atteso = Math.round((lordo - n(c.ritenuta) - n(c.recupero_anticipazione) - n(c.altre_detrazioni) - n(c.acconti_precedenti) - n(c.rinviato)) * 100) / 100;
  if (Math.abs(atteso - n(c.netto)) > 0.01) throw new Error("Certificato di pagamento non coerente: verificare ritenuta, detrazioni e acconti");
  const riga = (t: string, v: number, classe = "") => `<tr${classe ? ` class="${classe}"` : ""}><td>${t}</td><td class="num">${fmtEur(v)}</td></tr>`;
  const iva = aliquota != null ? Math.round(n(c.netto) * aliquota) / 100 : null;
  const conguagli = lavoriPeriodo == null ? 0 : Math.round((n(c.netto) - lavoriPeriodo) * 100) / 100;
  const dettaglio = lavoriPeriodo == null ? `
        ${riga("Lavori eseguiti a tutto il presente SAL", lordo, "forte")}
        ${n(c.varianti) ? riga("di cui varianti ed extra", n(c.varianti)) : ""}
        ${riga(`A dedurre: ritenuta di garanzia ${fmtPct(n(c.ritenuta_pct))} (a tutto oggi)`, -n(c.ritenuta))}
        ${n(c.recupero_anticipazione) ? riga("A dedurre: recupero dell'acconto (a tutto oggi)", -n(c.recupero_anticipazione)) : ""}
        ${n(c.altre_detrazioni) ? riga(`A dedurre: altre detrazioni${c.altre_detrazioni_nota ? ` — ${escHtml(c.altre_detrazioni_nota)}` : ""}`, -n(c.altre_detrazioni)) : ""}
        ${riga("A dedurre: certificati dei SAL precedenti", -n(c.acconti_precedenti))}
        ${n(c.rinviato) ? riga("Rinviato al prossimo certificato (arrotondamento)", -n(c.rinviato)) : ""}
      ` : `
        ${riga("Lavori di questo SAL", lavoriPeriodo, "forte")}
        ${conguagli ? riga("Detrazioni e conguagli del periodo", conguagli) : ""}
      `;
  return `
    <table class="doc-tabella" style="flex:1.3;">
      <tbody>
        ${dettaglio}
        ${riga("Netto di questo certificato", n(c.netto), iva != null ? "forte" : "totale")}
        ${iva != null ? riga(`IVA ${aliquota!.toLocaleString("it-IT")}%`, iva) + riga("Da pagare con questo SAL, IVA inclusa", Math.round((n(c.netto) + iva) * 100) / 100, "totale") : ""}
      </tbody>
    </table>`;
}

export interface FotoVerbale { url: string; data: string | null; didascalia: string | null }

/** Una pagina a sé dopo le firme: il verbale resta leggibile anche senza. Titoli e filetti dello stile unico (cssDocumento). */
export function buildFotoEAllegatiHtml(foto: FotoVerbale[], allegati: string[], _accento?: string): string {
  if (!foto.length && !allegati.length) return "";
  const titolo = (t: string) => `<div class="doc-sezione">${t}</div>`;
  const celle = foto.map((f, i) => `
    <figure style="margin:0;break-inside:avoid;">
      <img src="${escHtml(f.url)}" alt="Foto ${i + 1}" style="width:100%;height:180px;object-fit:cover;border-radius:3pt;border:.75pt solid var(--line);display:block;" />
      <figcaption class="nota" style="margin-top:3px;">${[`Foto ${i + 1}`, f.data ? fmtDate(f.data) : null, f.didascalia ? escHtml(f.didascalia) : null].filter(Boolean).join(" · ")}</figcaption>
    </figure>`).join("");
  return `
  <div style="break-before:page;">
    ${foto.length ? `${titolo("Documentazione fotografica")}<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:18px;">${celle}</div>` : ""}
    ${allegati.length ? `${titolo("Allegati al verbale")}<ol style="margin:0 0 14px 18px;line-height:1.7;">${allegati.map((a) => `<li>${escHtml(a)}</li>`).join("")}</ol>` : ""}
  </div>`;
}

export const chiaveVoce = (d: string | null | undefined) => (d ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Margini del foglio dello stile unico, in punti; la larghezza utile in mm serve alla veste. */
const MARGINE_LATERALE_MM = (pagina.margineLaterale * 25.4) / 72;

const arrotonda = (n: number, cifre = 2) => Math.round(n * 10 ** cifre) / 10 ** cifre;
const presente = (n: number | null | undefined): n is number => n != null && Number.isFinite(Number(n));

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
  const euro = (n: number | null) => n === null ? "—" : fmtEur(n);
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
    return `<tr class="riga-fase">
      <td class="num">${i + 1}</td>
      <td class="voce">${escHtml(voce.descrizione)}${voce.note ? `<div class="nota">${escHtml(voce.note)}</div>` : ""}</td>
      ${sintetico ? "" : "<td></td>"}<td class="num">${euro(importo)}</td>
    </tr>${righe}`;
  }).join("");
  const celle = sintetico ? 3 : 4;
  return `<table class="doc-tabella sal-lavorazioni" style="margin-top:12pt;margin-bottom:6pt;">
    <thead><tr><th style="width:23pt;">N.</th><th>Voce / lavorazione</th>
      ${sintetico ? "" : '<th style="width:114pt;text-align:right;">Quantità del periodo</th>'}
      <th style="width:104pt;text-align:right;">Importo di questo SAL</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="${celle}">Nessuna lavorazione aggiuntiva nel periodo.</td></tr>`}</tbody>
    <tfoot><tr class="totale"><td colspan="${celle - 1}">TOTALE DEL PERIODO</td><td class="num">${fmtEur(quota)}</td></tr></tfoot>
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
      const pImp = imp != null && pPct != null ? Math.round(imp * pPct) / 100 : null;
      const quota = cum != null && pImp != null ? Math.round((cum - pImp) * 100) / 100 : null;
      const qta = d.quantita_contratto
        ? `<span class="qta">${fmtQ(d.quantita_a_oggi) || "—"} su ${fmtQ(d.quantita_contratto)}${d.unita ? ` ${escHtml(d.unita)}` : ""}</span>`
        : "";
      // Uno zero si legge come un trattino: le righe ferme non fanno rumore, quelle che si muovono saltano all'occhio.
      const eur = (n: number | null) => n == null ? "" : Math.abs(n) < 0.005 ? "—" : fmtEur(n);
      const muove = quota != null ? Math.abs(quota) >= 0.005 : false;
      return `
    <tr class="riga-sottofase${muove ? " muove" : ""}">
      <td></td>
      <td class="voce"><div class="voce-dettaglio"><span>${escHtml(d.descrizione)}</span>${qta}</div></td>
      <td class="num">${imp != null ? fmtEur(imp) : ""}</td>
      ${perVoceAffidabile ? `<td class="num">${pPct != null ? pct(pPct) : ""}</td>` : ""}
      <td class="num">${pct(Number(d.percentuale_avanzamento))}</td>
      <td class="num">${eur(cum)}</td>
      ${perVoceAffidabile ? `<td class="num">${eur(pImp)}</td><td class="num quota">${eur(quota)}</td>` : ""}
    </tr>`;
    }).join("");
  const th = (t: string, al = "right", w = "") => `<th style="text-align:${al};padding-left:4pt;padding-right:4pt;${w ? `width:${w};` : ""}">${t}</th>`;
  const conDettaglio = (v: SalVoce) => extra.dettaglioSottofasi !== false && (v.sal_voci_sottofasi?.length ?? 0) > 0;
  const vociHtml = righe.map((r, i) => `
    <tr${conDettaglio(r.v) ? ` class="riga-fase"` : ""}>
      <td class="num" style="text-align:center;color:var(--muted);">${i + 1}</td>
      <td class="voce">${escHtml(r.v.descrizione)}${r.v.note ? `<div class="nota" style="margin-top:2px;">${escHtml(r.v.note)}</div>` : ""}</td>
      ${aMisura(r.v) ? `<td class="num" style="color:var(--muted);">a misura</td>
      ${perVoceAffidabile ? `<td></td>` : ""}
      <td class="num">${aMisura(r.v)!.quantita != null ? `${fmtQ(aMisura(r.v)!.quantita)}${aMisura(r.v)!.unita ? ` ${escHtml(aMisura(r.v)!.unita!)}` : ""}` : "—"}</td>` : `<td class="num">${fmtEur(r.contr)}</td>
      ${perVoceAffidabile ? `<td class="num">${pct(r.pPct)}</td>` : ""}
      <td class="num">
        <div style="display:flex;align-items:center;gap:4px;justify-content:flex-end;">
          <div style="position:relative;width:${perVoceAffidabile ? 26 : 36}px;height:5px;background:var(--line);border-radius:3px;overflow:hidden;">
            ${perVoceAffidabile ? `<div style="position:absolute;left:0;top:0;bottom:0;width:${r.pPct}%;background:var(--muted);"></div>` : ""}
            <div style="position:absolute;left:${perVoceAffidabile ? r.pPct : 0}%;top:0;bottom:0;width:${Number(r.v.percentuale_avanzamento) - (perVoceAffidabile ? r.pPct : 0)}%;background:var(--evidenza);"></div>
          </div>
          <span style="min-width:30px;text-align:right;">${pct(Number(r.v.percentuale_avanzamento))}</span>
        </div>
      </td>`}
      <td class="num">${fmtEur(r.cum)}</td>
      ${perVoceAffidabile ? `<td class="num">${fmtEur(r.p)}</td>` : ""}
      ${perVoceAffidabile ? `<td class="num" style="font-weight:700;">${fmtEur(r.quota)}</td>` : ""}
    </tr>${righeSottofasi(r.v)}`).join("");

  const statoLabel = STATO_LABELS[sal.stato] || sal.stato.toUpperCase();
  // Il certificato vale solo per i SAL di commessa: quelli di contratto della generale hanno il loro blocco.
  const certificato = !contratto && extra.certificato ? extra.certificato : null;
  const statoOk = ["approvato","firmato"].includes(sal.stato);
  const aliquota = Number.isFinite(Number(extra.aliquotaIva)) && extra.aliquotaIva != null ? Number(extra.aliquotaIva) : null;
  const certificatoHtml = certificato ? buildCertificatoHtml(certificato, aliquota, soloPeriodo ? economic.daFatturare : undefined) : "";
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
  const etichetta = (t: string) => `<div class="etichetta">${t}</div>`;
  const campoSal = (t: string, v: string | null | undefined) => v ? `<div class="campo"><div class="etichetta">${t}</div><div class="valore">${v}</div></div>` : "";
  const campo = (t: string, v: string | null | undefined) => v ? `<div style="margin-bottom:6pt;">${etichetta(t)}<div class="valore">${v}</div></div>` : "";
  // La veste propria (Vulcano): logo grande, piè in EB Garamond su ogni foglio. Larghezza utile: A4 meno i margini laterali.
  const veste = vesteHtml(sal.company_id, 210 - 2 * MARGINE_LATERALE_MM);
  // Il piè dello stile unico per chi non ha una veste: i dati societari, che con il logo non stanno più nella testata.
  const piede = veste.attiva ? "" : piedeSocietarioCss([
    [azienda.ragione_sociale, azienda.partita_iva ? `P.IVA ${azienda.partita_iva}` : ""].filter(Boolean).join(" — "),
    [indirizzo, azienda.telefono ? `Tel. ${azienda.telefono}` : "", azienda.email ?? ""].filter(Boolean).join(" · "),
  ]);
  const rigaRiep = (t: string, v: number, classe = "") => `<tr${classe ? ` class="${classe}"` : ""}><td>${t}</td><td class="num">${fmtEur(v)}</td></tr>`;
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
    .riferimenti { margin-top: 24pt; font-size: 6.5pt; color: var(--muted); }
    ${cssDocumento(colore, evidenza)}
    .sal-lavorazioni {
      --sal-tinta: #e8eef7;
      --sal-tinta: color-mix(in srgb, var(--accent) 17%, white);
      --sal-accento-scuro: #243c63;
      --sal-accento-scuro: color-mix(in srgb, var(--accent) 38%, var(--ink));
    }
    table.sal-lavorazioni thead th { background: transparent; color: var(--sal-accento-scuro); border-top: .75pt solid var(--sal-accento-scuro); border-bottom: 1.5pt solid var(--accent); font-size: 6.8pt; letter-spacing: .7pt; padding-top: 6pt; padding-bottom: 6pt; }
    table.sal-lavorazioni tr.riga-fase td {
      background: var(--sal-tinta);
      color: var(--sal-accento-scuro);
      font-weight: 700;
      border-top: .75pt solid var(--line);
    }
    table.sal-lavorazioni tr.riga-fase td:first-child { border-left: 2pt solid var(--accent); }
    table.sal-lavorazioni tr.riga-sottofase td {
      font-size: ${pagina.corpo - 0.5}pt;
      padding-top: 3pt;
      padding-bottom: 3pt;
      vertical-align: baseline;
    }
    table.sal-lavorazioni tr.riga-sottofase td.voce { padding-left: 12pt; }
    table.sal-lavorazioni.con-confronto td.num { padding-left: 3pt; padding-right: 4pt; }
    table.sal-lavorazioni.con-confronto td.voce { padding-right: 4pt; }
    .sal-lavorazioni .voce-dettaglio { display: flex; align-items: baseline; justify-content: space-between; gap: 4pt; }
    .sal-lavorazioni .voce-dettaglio > span:first-child { min-width: 0; }
    .sal-lavorazioni .qta {
      flex: 0 0 auto;
      white-space: nowrap;
      font-size: ${pagina.nota}pt;
      font-weight: 600;
      color: var(--sal-accento-scuro);
      background: var(--sal-tinta);
      border-radius: 3pt;
      padding: 0 3pt;
      font-variant-numeric: tabular-nums;
    }
    table.sal-lavorazioni tr.riga-sottofase.muove td.quota { font-weight: 700; color: var(--sal-accento-scuro); }
    table.sal-lavorazioni tfoot tr.totale td { background: transparent; color: var(--ink); border-top: 1.5pt solid var(--evidenza); border-bottom: 0; font-size: ${pagina.corpo + 1}pt; padding-top: 7pt; }
    .page { --sal-tinta: #e8eef7; --sal-tinta: color-mix(in srgb, var(--accent) 12%, white); --sal-accento-scuro: #243c63; --sal-accento-scuro: color-mix(in srgb, var(--accent) 38%, var(--ink)); }
    .sal-testa { display:flex; justify-content:space-between; align-items:flex-start; gap:16pt; padding-bottom:11pt; margin-bottom:12pt; border-bottom:2.25pt solid var(--evidenza); }
    .sal-testa .logo img { display:block; object-fit:contain; object-position:left center; }
    .sal-testa .ragione { font-size:15pt; font-weight:700; letter-spacing:-.2pt; color:var(--ink); }
    .sal-testa-dx { text-align:right; }
    .sal-kicker { font-size:7.2pt; text-transform:uppercase; letter-spacing:1.3pt; color:var(--muted); font-weight:700; }
    .sal-numero { font-size:27pt; font-weight:700; line-height:1.05; color:var(--evidenza); margin-top:2pt; letter-spacing:-.6pt; }
    .sal-data { font-size:8.5pt; color:var(--muted); margin:3pt 0 5pt; }
    .sal-parti { display:grid; grid-template-columns:1fr 1fr; column-gap:26pt; margin-bottom:10pt; }
    .sal-parti .campo { padding:6pt 0 5pt; border-bottom:.5pt solid var(--line); break-inside:avoid; }
    .sal-parti .etichetta { font-size:6.6pt; text-transform:uppercase; letter-spacing:1pt; color:var(--muted); font-weight:700; }
    .sal-parti .valore { font-size:9.5pt; margin-top:2pt; color:var(--ink); }
    .sal-riepilogo table.doc-tabella tr.totale td { background:var(--sal-tinta); color:var(--sal-accento-scuro); border-top:1.5pt solid var(--evidenza); font-size:10.5pt; padding:7pt 8pt; }
    .sal-avanz { flex:1; border:.75pt solid var(--line); border-radius:4pt; padding:10pt 12pt; }
    .sal-avanz .t { font-size:6.6pt; text-transform:uppercase; letter-spacing:1pt; color:var(--muted); font-weight:700; }
    .sal-avanz .p { font-size:22pt; font-weight:700; color:var(--evidenza); line-height:1.1; margin-top:3pt; }
    .sal-avanz .p small { font-size:8pt; font-weight:400; color:var(--muted); margin-left:3pt; }
    .sal-barra { display:flex; height:7pt; border-radius:4pt; overflow:hidden; background:var(--line); margin:8pt 0 7pt; }
    .sal-legenda { font-size:7.5pt; color:var(--muted); line-height:1.7; }
    .sal-legenda b { color:var(--ink); font-weight:600; }
    .sal-legenda i { display:inline-block; width:6pt; height:6pt; border-radius:2pt; margin-right:4pt; vertical-align:baseline; }
    .sal-note { border-left:2pt solid var(--accent); padding:2pt 0 2pt 9pt; white-space:pre-wrap; margin-bottom:14pt; color:var(--ink); }
    .sal-firma { flex:1; min-width:0; border:.75pt solid var(--line); border-radius:4pt; padding:8pt 10pt 9pt; min-height:84pt; }
    .sal-sintetico table.sal-lavorazioni tr.riga-fase td { padding-top: 3pt; padding-bottom: 3pt; }
    .sal-sintetico .riferimenti { margin-top: 8pt; }
    @media print { table.sal-lavorazioni tfoot { display: table-row-group; } }
    .doc-etichetta.attesa { color: var(--accent); border-color: var(--accent); }
    .doc-testata .logo { flex-shrink: 0; }${piede}${veste.css}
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
  <div class="sal-parti">
    ${campoSal("Committente", cliente ? `${escHtml(cliente)}${recapitoCliente ? `<div class="nota">${escHtml(recapitoCliente)}</div>` : ""}` : null)}
    ${campoSal("Commessa", order ? `${order.order_code ? `${escHtml(order.order_code)} — ` : ""}${escHtml(order.description)}` : null)}
    ${campoSal("Cantiere", indirizzoCantiere ? escHtml(indirizzoCantiere) : null)}
    ${campoSal("Contratto", datiContratto ? escHtml(datiContratto) : contrattoTot != null ? `Importo dei lavori ${fmtEur(contrattoTot)}${extra.importoVariantiApprovate ? ` · incluse varianti approvate ${fmtEur(extra.importoVariantiApprovate)}` : ""}` : null)}
  </div>

  <!-- Voci -->
  ${soloPeriodo ? tabellaDelPeriodo(voci, previous, economic.daFatturare, extra) : `
  <table class="doc-tabella sal-lavorazioni${perVoceAffidabile ? " con-confronto" : ""}" style="margin-top:12pt;margin-bottom:6pt;">
    <thead>
      <tr>
        ${th("N.", "center", "20px")}${th("Voce / lavorazione", "left")}${th("Importo contratto", "right", "72px")}
        ${perVoceAffidabile ? th("% prec.", "right", "33px") : ""}${perVoceAffidabile ? th(conMisure ? "% o quantità" : "% a oggi", "right", "64px") : th(conMisure ? "Avanzamento o quantità" : "Avanzamento", "right", "76px")}${th("A tutto il SAL", "right", "72px")}
        ${perVoceAffidabile ? th("Precedente", "right", "65px") + th("Questo SAL", "right", "67px") : ""}
      </tr>
    </thead>
    <tbody>${vociHtml}</tbody>
    <tfoot>
      <tr class="totale">
        <td></td><td>TOTALE</td>
        <td class="num">${conMisure ? "" : fmtEur(totaleContrattuale)}</td>
        ${perVoceAffidabile ? `<td></td>` : ""}
        <td class="num">${conMisure ? "" : pct(percMedia)}</td>
        <td class="num">${fmtEur(totaleSal)}</td>
        ${perVoceAffidabile ? `<td class="num">${fmtEur(sommaPrec)}</td><td class="num">${fmtEur(economic.daFatturare)}</td>` : ""}
      </tr>
    </tfoot>
  </table>
  ${perVoceAffidabile ? `<p class="nota" style="margin-bottom:14pt;">Barra: in grigio l'avanzamento dei SAL precedenti, a colore quello maturato con questo SAL.</p>` : `<div style="height:8px;"></div>`}`}

  <!-- Riepilogo economico -->
  <div class="sal-riepilogo" style="display:flex;gap:14pt;align-items:flex-start;margin-bottom:10pt;">
    ${contratto ? `<div style="flex:1.3;">${contrattoHtml}</div>` : certificato ? certificatoHtml : `<table class="doc-tabella" style="flex:1.3;">
      <tbody>
        ${soloPeriodo ? "" : rigaRiep("Lavori eseguiti a tutto il presente SAL", economic.totale) + rigaRiep("A dedurre: SAL precedenti", -economic.precedente)}
        ${rigaRiep(economic.daFatturare<0 ? "Rettifica da verificare" : "Quota nuova di questo SAL", economic.daFatturare, ivaQuota != null ? "forte" : "totale")}
        ${ivaQuota != null ? rigaRiep(`IVA ${aliquota!.toLocaleString("it-IT")}%`, ivaQuota) + rigaRiep("Totale della quota, IVA inclusa", Math.round((economic.daFatturare + ivaQuota) * 100) / 100, "totale") : ""}
      </tbody>
    </table>`}
    ${soloPeriodo || (conMisure && valoreContratto === null) ? "" : (oltreContratto > 0 || baseResiduo <= 0) ? `<div class="sal-avanz">
      <div class="t">${oltreContratto > 0 ? "Oltre il valore del contratto" : "Resta da eseguire"}</div>
      <div class="p">${fmtEur(oltreContratto > 0 ? oltreContratto : restaDaEseguire)}</div>
      <div class="nota" style="margin-top:3pt;">${valoreContratto !== null ? `su ${fmtEur(valoreContratto)} di valore aggiornato del contratto` : `su ${fmtEur(totaleContrattuale)} di voci del contratto`}</div>
    </div>` : (() => {
      const quota = (v: number) => Math.min(100, Math.max(0, (v / baseResiduo) * 100));
      const pPrec = quota(economic.precedente), pNuova = Math.min(100 - pPrec, quota(Math.max(0, economic.daFatturare)));
      return `<div class="sal-avanz">
      <div class="t">Avanzamento del contratto</div>
      <div class="p">${pct(quota(economic.totale))}<small>eseguito a tutto il presente SAL</small></div>
      <div class="sal-barra"><span style="width:${pPrec}%;background:var(--muted);"></span><span style="width:${pNuova}%;background:var(--evidenza);"></span></div>
      <div class="sal-legenda">
        <div><i style="background:var(--muted);"></i>SAL precedenti <b>${fmtEur(economic.precedente)}</b> · ${pct(pPrec)}</div>
        <div><i style="background:var(--evidenza);"></i>Questo SAL <b>${fmtEur(economic.daFatturare)}</b> · ${pct(quota(economic.daFatturare))}</div>
        <div><i style="background:var(--line);"></i>Resta da eseguire <b>${fmtEur(restaDaEseguire)}</b></div>
      </div>
      <div class="nota" style="margin-top:4pt;">${valoreContratto !== null ? `su ${fmtEur(valoreContratto)} di valore aggiornato del contratto` : `su ${fmtEur(totaleContrattuale)} di voci del contratto`}</div>
    </div>`;
    })()}
  </div>
  <p class="nota" style="margin:0 0 14pt;">Importi IVA esclusa salvo dove indicato. Questo documento non è una fattura e non attesta un pagamento.${certificato || contratto ? " La ritenuta di garanzia si restituisce allo svincolo, come da contratto." : " Acconti e fatture già emesse si verificano prima della fatturazione."}</p>
  ${sal.stato === "bozza" ? '<p style="margin:0 0 14pt;color:var(--warn);font-weight:bold;">BOZZA - Non emessa. Nessun link di approvazione attivo.</p>' : ""}
  ${sal.note ? `
  <div class="doc-sezione">Note</div>
  <div class="sal-note">${escHtml(sal.note)}</div>` : ""}

  <!-- Sottoscrizioni: il testo e i riquadri restano sullo stesso foglio -->
  <div style="break-inside:avoid;">
  <div class="doc-sezione">Sottoscrizioni</div>
  <p style="margin-bottom:14pt;">
    Il presente stato di avanzamento è redatto sulla base dei lavori eseguiti e verificati in cantiere alla data di emissione. Le parti, sottoscrivendolo, ne riconoscono le quantità e gli importi.
  </p>
  <div style="display:flex;gap:16pt;break-inside:avoid;">
    ${["Direttore dei lavori", "L'impresa", "Il committente"].map((ruolo, i) => `
    <div class="sal-firma">
      <div class="nota" style="text-transform:uppercase;letter-spacing:1pt;font-weight:700;font-size:6.6pt;">${ruolo}</div>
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
      <div style="height:34px;border-bottom:.5pt solid var(--ink);"></div>
      <div class="nota" style="margin-top:3px;">Firma e timbro</div>
      <div style="height:16px;border-bottom:.5pt solid var(--line);"></div>
      <div class="nota" style="margin-top:3px;">Luogo e data</div>`}
    </div>`).join("")}
  </div>
  </div>

  ${buildFotoEAllegatiHtml(extra.foto ?? [], extra.allegati ?? [], colore)}

  <!-- Riferimenti tecnici: una riga sopra il piè -->
  <div class="riferimenti">SAL n. ${sal.numero_sal} del ${fmtDate(sal.data_emissione)} · ${escHtml(brandFooter) || "Edilizia in Cloud"}</div>

</div>
${veste.chiudi}</body>
</html>`;
}

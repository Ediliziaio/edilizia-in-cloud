/**
 * Chi può leggere un documento di commessa (order_attachments.access_scope).
 *
 * La colonna ha come valore di partenza «riservato», che solo un amministratore può scrivere e
 * leggere: un inserimento che non dice l'ambito viene rifiutato (42501) a tutto il resto
 * dell'ufficio, e se lo fa un amministratore nessun altro vede il documento (24/12/2026).
 * Ogni inserimento passa quindi da qui, oppure scrive l'ambito a mano.
 *
 * Gli ambiti, come li controlla private.office_attachment_allowed:
 *   operativo  chi vede la commessa
 *   vendita    chi vede gli importi di vendita (contratti, preventivi, fatture ai clienti)
 *   costi      chi vede i costi o gestisce gli acquisti
 *   riservato  solo gli amministratori
 * «personale» (HR) c'è nel database ma nessuno di questi caricamenti lo usa.
 */
export type AmbitoDocumento = "operativo" | "vendita" | "costi" | "riservato";

/** I diritti di chi carica, con i nomi di usePermissions(). */
export interface DirittiAmbito {
  isAdmin: boolean;
  canViewCosts: boolean;
  canViewOrderAmounts: boolean;
  isLoading?: boolean;
}

/**
 * L'ambito voluto; se chi carica non può scriverlo, il primo più largo che può (costi → vendita →
 * operativo), come per la bolla dell'arrivo merce: chi ha in mano il documento non deve vederselo
 * rifiutare. «Riservato» si allarga al massimo a «costi»: oltre, è il database a rifiutare.
 */
export function ambitoConsentito(voluto: AmbitoDocumento, chi: DirittiAmbito): AmbitoDocumento {
  // Diritti non ancora letti: si chiede l'ambito giusto e decide il server, mai uno più largo.
  if (chi.isAdmin || chi.isLoading) return voluto;
  if (voluto === "riservato") return "costi";
  if (voluto === "costi" && chi.canViewCosts) return "costi";
  if (voluto !== "operativo" && chi.canViewOrderAmounts) return "vendita";
  return "operativo";
}

const parole = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Tutti i numeri dell'operazione, margine compreso. */
const NOME_RISERVATO = /\b(business ?plan|piano economico( finanziario)?|margin[ei]|marginalita)\b/;

/** Documenti che da soli dicono quanto paga l'azienda. */
const NOME_COSTI =
  /\b(sub ?appalto|(ordin[ei]|fattur[ae]|prezz[io]) (di |d )?acquist[oi]|(analisi|riepilogo) (dei |di |del )?cost[oi])\b/;

/** Una controparte che si paga: un suo contratto, preventivo, fattura o listino mostra dei costi. */
const CHI_SI_PAGA = /\b(fornitor[ei]|sub ?appalt\w*|nol[io]|nolegg\w*)\b/;
const LISTINO = /\b(listin[io]|prezz[io])\b/;

/** Importi: contratti, preventivi, fatture, pagamenti, compravendite, e i redditi del cliente. */
const NOME_VENDITA =
  /\b(contratt[oi]|preventiv[oi]|offert[ae]|quotazion[ei]|estimativ[oi]|conferm[ae] (d |di )?ordin[ei]|ordin[ei] firmat[oi]|propost[ae] (firmat[ae]|(di |d )?acquisto)|mandat[oi]|fattur[ae]|bonific[oi]|pagament[oi]|accont[oi]|saldo|caparr[ae]|finanziament[oi]|mutu[oi]|preliminar[ei] (di |d )?(compra)?vendita|compromess[oi]|rogit[oi]|isee|(modello|mod) 730|730 20\d\d|cud|reddit[oi]|bust[ae] paga)\b/;

/** L'ambito proposto dal nome del file (o della voce) e da quello della cartella in cui va. */
export function ambitoDaNome(nome: string, cartella?: string | null): AmbitoDocumento {
  const testo = `${parole(nome)} | ${parole(cartella ?? "")}`;
  if (NOME_RISERVATO.test(testo)) return "riservato";
  const conImporti = NOME_VENDITA.test(testo);
  if (NOME_COSTI.test(testo) || (CHI_SI_PAGA.test(testo) && (conImporti || LISTINO.test(testo)))) return "costi";
  return conImporti ? "vendita" : "operativo";
}

/**
 * L'ambito di un file scelto mentre si crea la commessa. Un file che il cliente deve vedere si
 * ferma a «vendita»: il cliente non legge «costi» né «riservato» e non lo troverebbe nella sua area.
 */
export function ambitoFileInCoda(
  pf: { file: { name: string }; visibleToCustomer: boolean },
  cartellaId: string | null,
  cartelle: readonly { id: string; nome: string }[],
  chi: DirittiAmbito,
): AmbitoDocumento {
  const proposto = ambitoDaNome(pf.file.name, cartelle.find((c) => c.id === cartellaId)?.nome);
  return ambitoConsentito(pf.visibleToCustomer && proposto !== "operativo" ? "vendita" : proposto, chi);
}

/**
 * I documenti richiesti di una commessa generale, voce per voce (le chiavi di VOCI_DI_PARTENZA:
 * ambitoDocumento.test.ts controlla che ci siano tutte). Il contratto firmato passa da
 * archiviaContrattoAppalto, che lo salva già in «vendita».
 */
const AMBITO_VOCE: Record<string, AmbitoDocumento | "dal_nome"> = {
  // Importi verso il committente o l'acquirente.
  contratto_firmato: "vendita",
  atti_aggiuntivi: "vendita",
  cauzione_definitiva: "vendita",
  garanzia_anticipazione: "vendita",
  polizza_car: "vendita",
  preliminare: "vendita",
  fideiussione_122: "vendita",
  rogito: "vendita",
  // Quanto è costata l'operazione.
  atto_acquisto: "costi",
  contratti_finanziamento: "costi",
  // Tutti i numeri dell'operazione, margine compreso.
  business_plan: "riservato",
  // Sicurezza, pratiche, disegni e materiale dell'unità: servono a chi segue i lavori.
  psc: "operativo",
  notifica_preliminare: "operativo",
  nomina_cse: "operativo",
  durc: "operativo",
  visure_catastali: "operativo",
  titolo_edilizio: "operativo",
  polizza_decennale: "operativo",
  agibilita: "operativo",
  ape: "operativo",
  accatastamento: "operativo",
  planimetria: "operativo",
  capitolato_unita: "operativo",
  foto_render: "operativo",
  // Il progetto lo legge il cantiere, il computo estimativo ha i prezzi.
  progetto_computo: "dal_nome",
};

/** Una voce aggiunta dall'azienda («az-…») vale per come si chiama, lei e il file. */
export function ambitoVoce(voce: { id: string; nome: string }, nomeFile: string): AmbitoDocumento {
  const ambito = Object.hasOwn(AMBITO_VOCE, voce.id) ? AMBITO_VOCE[voce.id] : null;
  if (ambito === "dal_nome") return ambitoDaNome(nomeFile);
  return ambito ?? ambitoDaNome(`${voce.nome} | ${nomeFile}`);
}

export const vociConAmbito = (): string[] => Object.keys(AMBITO_VOCE);

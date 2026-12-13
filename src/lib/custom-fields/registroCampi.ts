/**
 * Registro unico dei campi personalizzati dell'azienda (lacuna M2 del piano del 08/12/2026).
 *
 * Una definizione in un posto, i valori dove stanno adesso: il registro unifica la VISTA, non lo storage.
 * I campi dei rapportini e dei verbali restano dentro il documento (`campo_rapportini.campi_extra`) con la
 * loro etichetta e il loro tipo, e si modificano SOLO nell'editor del modulo — vedi `MODIFICA_IN_LOCO`.
 *
 * Modulo puro: niente React, niente Supabase. Si prova senza montare nulla.
 */

/** Una riga della vista `v_campi_personalizzati_azienda`. */
export interface CampoRegistro {
  provenienza: "custom_field" | "modulo_cantiere";
  company_id: string;
  oggetto: string;
  definizione_id: string;
  modulo_id: string | null;
  modulo_nome: string | null;
  chiave: string;
  nome: string;
  tipo: string;
  obbligatorio: boolean;
  opzioni: string[];
  unita: string | null;
  aiuto: string | null;
  chi_compila: string | null;
  livello: string | null;
  stampa: string | null;
  archiviato: boolean;
  documenti_con_valore: number;
  aggiornato_il: string | null;
  gestito_in: string;
}

/**
 * Perché dal registro non si modifica niente.
 *
 * Salvare un campo di modulo vuol dire passare da `moduli_cantiere_salva`, che riscrive lo schema INTERO
 * (`authenticated` non ha la scrittura sulla tabella). Un salvataggio costruito qui normalizzerebbe lo
 * schema con `leggiSchema`, che butta via ciò che non conosce: le etichette tradotte del Lotto 3 e il
 * livello «riga materiale» del Lotto 4 sparirebbero in silenzio, senza che nessun controllo lo dica.
 * Quindi il registro mostra e rimanda; l'etichetta, l'aiuto e l'obbligatorietà si cambiano nel loro editor,
 * che conosce la forma completa dello schema.
 */
export const MODIFICA_IN_LOCO = false;

/** Gli oggetti che il registro aggiunge ai `object_type` dell'altro impianto. `rapportino` è già preso. */
export const OGGETTI_MODULO: Record<string, string> = {
  modulo_rapportino: "Rapportino di cantiere",
  modulo_verbale: "Verbale di collaudo",
};

const TIPI: Record<string, string> = {
  text: "Testo", textarea: "Testo lungo", number: "Numero", date: "Data",
  select: "Una scelta", radio: "Una scelta", multiselect: "Più scelte",
  boolean: "Sì / No", checkbox: "Sì / No", file: "Allegato", currency: "Importo",
};
export const tipoCampoRegistro = (tipo: string) => TIPI[tipo] ?? tipo;

const STAMPA: Record<string, string> = {
  mai: "Non esce dal gestionale",
  interno: "Solo sulle copie interne",
  cliente: "Anche nel documento al cliente",
};
export const stampaCampoRegistro = (stampa: string | null) => (stampa ? STAMPA[stampa] ?? stampa : "");

/** Dove si compila: la riga che spiega all'azienda chi vede quel campo e quando. */
export function doveSiCompila(c: CampoRegistro): string {
  if (c.provenienza !== "modulo_cantiere") return OGGETTI_MODULO[c.oggetto] ?? c.oggetto;
  const chi = c.chi_compila === "capo" ? "solo il capocantiere" : "chi compila il rapportino";
  // `riga_materiale` è il livello aggiunto dal lotto dei materiali configurabili: il valore vive dentro la riga di
  // materiale (`materiali_usati[].campi`), non in `campi_extra`, e si compila una volta per materiale.
  const dove = c.livello === "fase" ? "su ogni fase"
    : c.livello === "riga_materiale" ? "su ogni riga di materiale"
    : c.oggetto === "modulo_verbale" ? "sul verbale" : "sul rapportino";
  return `${dove}, ${chi}`;
}

/** Lo stesso confronto dell'altro impianto: spazi normalizzati, maiuscole indifferenti. */
export const normalizzaNomeCampo = (nome: string) =>
  nome.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");

export interface NomeDoppio {
  nome: string;
  oggetto: string;
  provenienza: CampoRegistro["provenienza"];
  gestito_in: string;
}

/**
 * I campi dell'ALTRO impianto che portano già questo nome. Serve ad avvisare, non a bloccare: tre «Metri
 * posati» che significano cose diverse nascono perché nessuno sapeva del primo.
 *
 * `provenienzaEsclusa` è l'impianto in cui si sta creando il campo: i doppioni dentro lo stesso impianto li
 * controlla già chi li crea (`validateForm` sui campi personalizzati, `validaSchema` sui moduli).
 */
export function nomiDoppiAltroImpianto(
  registro: CampoRegistro[],
  nome: string,
  provenienzaEsclusa: CampoRegistro["provenienza"],
  etichettaOggetto: (oggetto: string) => string = (o) => OGGETTI_MODULO[o] ?? o,
): NomeDoppio[] {
  const cercato = normalizzaNomeCampo(nome);
  if (!cercato) return [];
  const visti = new Set<string>();
  const doppi: NomeDoppio[] = [];
  for (const c of registro) {
    if (c.provenienza === provenienzaEsclusa) continue;
    if (c.archiviato) continue;
    if (normalizzaNomeCampo(c.nome) !== cercato) continue;
    const chiave = `${c.provenienza}:${c.oggetto}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    doppi.push({ nome: c.nome.trim(), oggetto: etichettaOggetto(c.oggetto), provenienza: c.provenienza, gestito_in: c.gestito_in });
  }
  return doppi;
}

/**
 * Perché le voci libere del rapportino (`rapportino_voci_libere`) NON sono una terza provenienza.
 *
 * Il Lotto 4 (materiali e righe configurabili) non ha lasciato la sua nota in fondo al piano, quindi la
 * decisione sta qui, coi numeri letti il 08/12/2026: 153 righe in `rapportino_voci_libere`, ognuna con
 * `rapportino_id` e `order_id`. Sono RIGHE SCRITTE SU UN DOCUMENTO — descrizione, quantità, unità, prezzo —
 * non definizioni dell'azienda: non esiste una riga «questa azienda ha la voce X» da elencare, e dentro il
 * registro ogni voce comparirebbe una volta per rapportino. Le definizioni da cui quelle righe nascono
 * sono il listino (`tariffe_aziendali`, già nel catalogo «Modelli e schede tecniche») e i costi aziendali.
 * Se il Lotto 4 aggiunge campi propri a livello di riga di materiale, quelli sì entrano nel registro: sono
 * `CampoModulo` con `livello` nuovo, e la vista li prende già senza modifiche.
 */
export const VOCI_LIBERE_FUORI_DAL_REGISTRO =
  "Le voci libere del rapportino sono righe scritte su un documento, non definizioni dell’azienda: nel registro ci sono i loro listini, non le righe.";

export interface ChiaveDoppiaFraModuli {
  chiave: string;
  /** I moduli che la usano, col nome che l'azienda gli ha dato. */
  moduli: { modulo_id: string; modulo_nome: string; nome: string; tipo: string }[];
}

/**
 * La stessa chiave usata da due moduli diversi dello stesso tipo, nella stessa azienda.
 *
 * Nasce con i moduli multipli: finché il modulo era uno solo, `validaSchema` bastava. Adesso due moduli di
 * rapportino possono dichiarare la stessa `chiave` con etichetta o tipo diversi, e il valore finisce nello
 * stesso posto — `campo_rapportini.campi_extra`, che non sa da quale modulo viene. Nei totali e negli export
 * le due cose si sommano come se fossero una.
 *
 * Non si blocca: due moduli che chiamano «metri_posati» la stessa cosa vanno benissimo, ed è il motivo per cui
 * la chiave si condivide apposta. Si avvisa quando etichetta o tipo non coincidono.
 */
export function chiaviDoppieFraModuli(registro: CampoRegistro[]): ChiaveDoppiaFraModuli[] {
  const per = new Map<string, CampoRegistro[]>();
  for (const c of registro) {
    if (c.provenienza !== "modulo_cantiere" || c.archiviato || !c.chiave) continue;
    const k = `${c.oggetto}:${c.chiave}`;
    per.set(k, [...(per.get(k) ?? []), c]);
  }
  const doppie: ChiaveDoppiaFraModuli[] = [];
  for (const righe of per.values()) {
    const moduli = new Map(righe.map(r => [r.modulo_id ?? "", r]));
    if (moduli.size < 2) continue;
    const discordi = new Set(righe.map(r => `${normalizzaNomeCampo(r.nome)}|${r.tipo}`)).size > 1;
    if (!discordi) continue;
    doppie.push({
      chiave: righe[0].chiave,
      moduli: [...moduli.values()].map(r => ({
        modulo_id: r.modulo_id ?? "", modulo_nome: r.modulo_nome ?? "", nome: r.nome, tipo: r.tipo,
      })),
    });
  }
  return doppie;
}

/**
 * Copertura dei dati di un cliente (§5 del master prompt): per ogni metrica la fonte, il dettaglio
 * a cui arriva, se oggi c'è, cosa manca e chi lo sistema. Tutto dedotto dai collegamenti, senza
 * chiamate in più: se un dato non si può sapere da qui, si dice «da verificare», non «disponibile».
 */
import { giornoIso } from "@/lib/periodoReport";
import { giorno, statoAccount, statoGoogle, statoMeta, type Collegamento } from "./commerciale";

export type Disponibilita = "disponibile" | "parziale" | "autorizzazione" | "non_collegata" | "non_disponibile";
export const NOMI_DISPONIBILITA: Record<Disponibilita, string> = {
  disponibile: "Disponibile", parziale: "Parziale", autorizzazione: "Manca l'autorizzazione", non_collegata: "Non collegata", non_disponibile: "Non disponibile",
};

export interface RigaCopertura {
  metrica: string; fonte: string; dettaglio: string; stato: Disponibilita;
  /** Cosa si vede adesso, in parole: «letto il 16/12», «ferma dal 10/12». */
  nota: string; intervento: string | null; chi: "Titolare del cliente" | "Agenzia" | "Integrazioni" | null;
}

/** Oltre due giorni senza una lettura, la spesa di ieri può mancare. */
const GIORNI_LETTURA = 2;

function giorniDa(iso: string, oggi: Date) {
  const g = iso.length === 10 ? iso : giornoIso(new Date(iso));
  return Math.round((Date.parse(giornoIso(oggi)) - Date.parse(g)) / 86_400_000);
}

const ultima = (date: (string | null)[]) => date.filter((d): d is string => !!d).sort().at(-1) ?? null;

/** Lo stato di tutto ciò che arriva da Meta (spesa, consegna, lead dichiarati): stesse regole. */
function statoDatiMeta(c: Collegamento, oggi: Date): Pick<RigaCopertura, "stato" | "nota" | "intervento" | "chi"> {
  const m = statoMeta(c);
  if (m.esito === "assente") return { stato: "non_collegata", nota: "Meta non è collegato", intervento: "Collegare Meta da Impostazioni → Integrazioni", chi: "Titolare del cliente" };
  if (m.esito === "fuori") return { stato: "autorizzazione", nota: `Accesso scaduto${c.meta?.ultimo_ok ? `, ultimo dato buono il ${giorno(c.meta.ultimo_ok)}` : ""}`, intervento: "Ricollegare Meta: lo fa chi ha dato l'accesso", chi: "Titolare del cliente" };
  if (c.account.length === 0) return { stato: "parziale", nota: "Nessun account pubblicitario scelto", intervento: "Scegliere gli account in Integrazioni → Meta", chi: "Agenzia" };
  const bloccati = c.account.filter((a) => statoAccount(a));
  const letto = ultima(c.account.map((a) => a.aggiornato));
  if (!letto) return { stato: "parziale", nota: "Nessun dato negli ultimi 30 giorni", intervento: "Capire se le campagne sono ferme o se la lettura non parte", chi: "Integrazioni" };
  if (giorniDa(letto, oggi) > GIORNI_LETTURA) return { stato: "parziale", nota: `Ultima lettura il ${giorno(letto)}`, intervento: "Verificare la sincronizzazione: i giorni dopo possono mancare", chi: "Integrazioni" };
  if (bloccati.length > 0) return { stato: "parziale", nota: `${bloccati.map((a) => `${a.nome}: ${statoAccount(a)?.toLowerCase()}`).join("; ")}`, intervento: "Sistemare l'account in Meta", chi: "Titolare del cliente" };
  return { stato: "disponibile", nota: `Letto il ${giorno(letto)}`, intervento: null, chi: null };
}

export function coperturaCliente(c: Collegamento, oggi = new Date()): RigaCopertura[] {
  const meta = statoDatiMeta(c, oggi), g = statoGoogle(c), m = statoMeta(c);
  const google: Pick<RigaCopertura, "stato" | "nota" | "intervento" | "chi"> =
    g.esito === "assente" ? { stato: "non_collegata", nota: "Google Ads non è collegato", intervento: "Collegare Google Ads se il cliente lo usa", chi: "Titolare del cliente" }
    : g.esito === "fuori" ? { stato: "autorizzazione", nota: "Accesso da rinnovare", intervento: "Ricollegare Google Ads", chi: "Titolare del cliente" }
    : g.esito === "attenzione" ? { stato: "parziale", nota: g.testo, intervento: c.google?.stato === "needs_customer_selection" ? "Scegliere l'account Google Ads" : "Guardare l'errore in Integrazioni → Google Ads", chi: c.google?.stato === "needs_customer_selection" ? "Agenzia" : "Integrazioni" }
    : c.google?.ultimo_ok && giorniDa(c.google.ultimo_ok, oggi) > GIORNI_LETTURA ? { stato: "parziale", nota: `Ultima lettura il ${giorno(c.google.ultimo_ok)}`, intervento: "Verificare la sincronizzazione di Google Ads", chi: "Integrazioni" }
    : { stato: "disponibile", nota: c.google?.ultimo_ok ? `Letto il ${giorno(c.google.ultimo_ok)}` : "Collegato", intervento: null, chi: null };

  // I lead dei moduli entrano solo se c'è almeno un modulo attivo, e chi li riceve deve averli visti arrivare.
  const moduli: Pick<RigaCopertura, "stato" | "nota" | "intervento" | "chi"> =
    m.esito === "assente" || m.esito === "fuori" ? meta
    : c.moduli === 0 ? { stato: "parziale", nota: "Nessun modulo lead attivo", intervento: "Attivare i moduli in Integrazioni → Meta: senza, i lead di Facebook non entrano", chi: "Agenzia" }
    : { stato: "disponibile", nota: `${c.moduli === 1 ? "1 modulo attivo" : `${c.moduli} moduli attivi`}${c.ultimo_lead_meta ? `, ultimo lead il ${giorno(c.ultimo_lead_meta)}` : ", nessun lead ancora arrivato"}`, intervento: null, chi: null };

  return [
    { metrica: "Spesa Meta", fonte: "Meta, letta ogni giorno", dettaglio: "Giorno · campagna, gruppo, inserzione (contata una volta)", ...meta },
    { metrica: "Impression, clic, CPM", fonte: "Meta, letta ogni giorno", dettaglio: "Giorno · per livello. Copertura e frequenza non si sommano tra campagne", ...meta },
    { metrica: "Lead dichiarati da Meta", fonte: "Meta, letta ogni giorno", dettaglio: "Giorno · campagna. Diversi dai lead del CRM", ...meta },
    { metrica: "Lead dei moduli nel CRM", fonte: "Moduli Meta → contatti del cliente", dettaglio: "Singolo lead, con campagna e modulo", ...moduli },
    { metrica: "Spesa e clic Google Ads", fonte: "Google Ads", dettaglio: "Giorno · campagna", ...google },
    { metrica: "Parole chiave e termini di ricerca", fonte: "Google Ads", dettaglio: "—", stato: "non_disponibile", nota: "Non ancora letti dal sistema", intervento: null, chi: null },
    { metrica: "Spesa inserita a mano", fonte: "Costi delle campagne del cliente", dettaglio: "Giorno · abbinata per nome di campagna, non per id", stato: "disponibile", nota: "Conta solo se inserita", intervento: null, chi: null },
    { metrica: "Lead, appuntamenti, preventivi", fonte: "CRM del cliente", dettaglio: "Singolo record", stato: "disponibile", nota: "Sempre, con i permessi Marketing e Contatti", intervento: null, chi: null },
    { metrica: "Ordini e valore", fonte: "Commesse del cliente", dettaglio: "Singolo ordine", stato: "parziale", nota: "Arrivano alla campagna solo gli ordini collegati a un'opportunità o a un preventivo", intervento: "Collegare l'ordine all'opportunità quando si crea", chi: "Titolare del cliente" },
  ];
}

/** Il riassunto per il titolo: «6 su 9 disponibili». Le non disponibili per natura non contano come mancanti. */
export function riassuntoCopertura(righe: RigaCopertura[]) {
  const contano = righe.filter((r) => r.stato !== "non_disponibile");
  return { disponibili: contano.filter((r) => r.stato === "disponibile").length, totale: contano.length, daSistemare: righe.filter((r) => r.intervento !== null).length };
}

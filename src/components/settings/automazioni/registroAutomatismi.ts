/**
 * Impostazioni → Automazioni: l'elenco degli automatismi dell'azienda (decisione del titolare, 15/11/2026).
 *
 * Una riga per automatismo: cosa fa, se è acceso o spento, l'ultimo controllo o esito.
 * Per aggiungerne uno (Tesoreria, Subappalti, Rapportini…) si aggiunge UN elemento ad
 * `AUTOMATISMI` qui sotto, con i due hook che lo descrivono. Niente pagine nuove, niente
 * interruttori sparsi altrove. Istruzioni complete: docs/automazioni-acquisti.md §3.
 */
import type { ComponentType } from "react";
import { useCollegamentoAutomatico, useSalvaCollegamentoAutomatico } from "@/hooks/useCollegamentoAutomatico";
import {
  useRegistrazioneAutomatica,
  useSalvaRegistrazioneAutomatica,
  useUltimaRegistrazioneAutomatica,
} from "@/hooks/useRegistrazioneAutomatica";
import { MotiviRegistrazione } from "@/components/settings/automazioni/MotiviRegistrazione";
import { VerificaCollegamentiDialog } from "@/components/acquisti/VerificaCollegamentiDialog";
import { useUltimoCollegamento } from "@/hooks/useUltimoCollegamento";
import { useUltimoCollegamentoSubappalti } from "@/hooks/useUltimoCollegamentoSubappalti";
import { useUltimoEsitoBollette } from "@/hooks/useUltimoEsitoBollette";
import { useUltimoEsitoTesoreria } from "@/hooks/useUltimoEsitoTesoreria";
import { useUltimoEsitoFornitoriDalleFatture } from "@/hooks/useUltimoEsitoFornitoriDalleFatture";

/** Lo stato dell'interruttore, letto dal server. */
export interface StatoAutomatismo {
  acceso: boolean;
  caricamento: boolean;
  /** Salva il nuovo valore. Chi può farlo lo decide il database; la pagina lo blocca a chi non amministra. */
  cambia: (acceso: boolean) => void;
  salvataggio: boolean;
  /** La lettura è fallita: la pagina non deve dire «Spento» se non lo sa. */
  errore?: boolean;
  riprova?: () => void;
}

/** L'ultimo controllo o esito: cosa ha fatto l'automatismo l'ultima volta, o cosa aspetta. */
export interface UltimoEsito {
  /** ISO, se c'è una data. */
  quando: string | null;
  testo: string;
  tono: "neutro" | "ok" | "attenzione" | "errore";
  /** La frase da tradurre, coi segnaposto e i loro valori (vedi `esito.ts`). Senza, si mostra `testo`. */
  frase?: string;
  valori?: Record<string, number>;
  /** Quante cose aspettano una persona: stanno in «Da fare», in cima alla pagina, e non si ripetono qui. */
  attesa?: number;
  /** La lettura è fallita: non si sa se qualcosa aspetta, quindi nessuno può dire «niente da fare». */
  nonLetto?: boolean;
}

export interface Automatismo {
  /** Stabile nel tempo: serve ai test e agli indirizzi (#id). */
  id: string;
  /** L'area che lo possiede: Acquisti, Tesoreria, Subappalti, Rapportini… */
  area: string;
  titolo: string;
  /** Una frase sola, sempre visibile accanto all'interruttore. */
  inBreve?: string;
  /**
   * `id` dell'automatismo di cui segue l'interruttore. Queste righe stanno sotto quella voce e non
   * hanno un interruttore loro: cinque interruttori sulla stessa impostazione sembravano cinque scelte.
   */
  segue?: string;
  /** Dove si fa il lavoro che aspetta: si mostra solo se l'esito chiede attenzione. */
  dove?: { to: string; etichetta: string; permesso?: "canViewSettingsSuppliers" | "canViewTesoreria" | "canViewCosts" };
  /** Cosa fa, per esteso: si legge aprendo «Come funziona». */
  cosaFa: string;
  /** Cosa succede se resta spento (di base tutti nascono spenti, salvo decisione diversa del titolare). */
  daSpento: string;
  useStato: (companyId: string) => StatoAutomatismo;
  /** Facoltativo: senza, la riga dice «nessun esito registrato». */
  useUltimoEsito?: (companyId: string) => UltimoEsito | null | undefined;
  /**
   * Facoltativo: un'azione sotto l'ultimo esito (es. aprire le proposte da confermare).
   * `puoModificare` = l'utente può confermare/annullare; il database lo ricontrolla comunque.
   */
  Azione?: ComponentType<{ companyId: string; puoModificare: boolean }>;
}

/**
 * L'interruttore comune del collegamento automatico. Gli automatismi che lo seguono (tesoreria,
 * subappalti…) usano questo stesso `useStato`: l'interruttore resta uno solo.
 */
export function useStatoCollegamento(companyId: string): StatoAutomatismo {
  const { data = false, isLoading, isError, refetch } = useCollegamentoAutomatico(companyId);
  const salva = useSalvaCollegamentoAutomatico(companyId);
  return { acceso: data, caricamento: isLoading, cambia: (v) => salva.mutate(v), salvataggio: salva.isPending, errore: isError, riprova: () => void refetch() };
}

/**
 * La registrazione automatica delle fatture ricevute ha un interruttore SUO, non quello comune
 * dei collegamenti: collegare due documenti è una cosa, far nascere una riga di costo in
 * contabilità è un'altra, e il titolare la accende dopo aver guardato l'anteprima.
 */
export function useStatoRegistrazione(companyId: string): StatoAutomatismo {
  const { data = false, isLoading, isError, refetch } = useRegistrazioneAutomatica(companyId);
  const salva = useSalvaRegistrazioneAutomatica(companyId);
  return { acceso: data, caricamento: isLoading, cambia: (v) => salva.mutate(v), salvataggio: salva.isPending, errore: isError, riprova: () => void refetch() };
}

export const AUTOMATISMI: Automatismo[] = [
  {
    id: "registrazione-fatture-ricevute",
    area: "Fatture ricevute",
    titolo: "Registrazione automatica delle fatture ricevute",
    inBreve: "Registra da sola le fatture dove non c'è niente da decidere.",
    cosaFa:
      "Registra la fattura solo se tutto è certo: il fornitore si riconosce dalla partita IVA o dal codice fiscale, si sanno già il conto di costo e la commessa (oppure hai detto che quel fornitore è una spesa generale), gli importi tornano e non c'è niente in sospeso. Note di credito, autofatture e fatture di subappalto le registri sempre tu.",
    daSpento:
      "Da spento registri tu, come sempre. Prima di accenderlo guarda l'anteprima: dice quali passerebbero. Una registrazione automatica si annulla come una fatta a mano.",
    useStato: useStatoRegistrazione,
    useUltimoEsito: useUltimaRegistrazioneAutomatica,
    Azione: MotiviRegistrazione,
  },
  {
    id: "collegamento-documenti",
    area: "Tutti i collegamenti",
    titolo: "Collegamento automatico dei documenti",
    inBreve: "Se il collegamento è certo lo fa da solo, se c'è un dubbio chiede a te.",
    cosaFa:
      "Quando un collegamento è certo — un solo documento possibile e tutti i dati che tornano (stesso fornitore, stesso numero di bolla, data vicina…) — lo fa da solo. Vale per fatture, bolle, ordini, commesse, pagamenti e subappalti.",
    daSpento: "Da spento il collegamento certo ti viene proposto e lo confermi con un clic. Quando c'è un dubbio ti chiede sempre, acceso o spento.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoCollegamento,
    Azione: VerificaCollegamentiDialog,
  },
  {
    id: "fornitori-dalle-fatture",
    area: "Fornitori",
    titolo: "Fornitori dalle fatture",
    segue: "collegamento-documenti",
    dove: { to: "/azienda/impostazioni/fornitori", etichetta: "Fornitori", permesso: "canViewSettingsSuppliers" },
    cosaFa:
      "Quando arriva una fattura di un cedente che non è in rubrica, crea il fornitore da solo: una volta per partita IVA, anche se il nome è scritto in modi diversi, e mai per l'azienda stessa, un estero o un identificativo non valido. Il tipo lo mette solo se è certo (subappaltatore, luce e gas, banche…); il subappaltatore entra anche nel suo elenco.",
    daSpento: "Da spento non crea niente: il cedente compare in Fornitori → «Rivedi e crea», dove scegli tu quali creare.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoFornitoriDalleFatture,
  },
  {
    id: "subappalti-fattura-contratto-sal",
    area: "Subappalti",
    titolo: "Fattura del subappaltatore al suo contratto e SAL",
    segue: "collegamento-documenti",
    cosaFa:
      "Quando arriva la fattura di un subappaltatore la collega al suo contratto e al SAL, se è certo: stessa partita IVA, SAL citato in fattura e già verificato, importo uguale al SAL (al periodo o al netto, con l'acconto già scalato). Lo fa un giro del server, senza AI.",
    daSpento:
      "Da spento la fattura ti viene proposta nella sua scheda e la colleghi con un clic. Una fattura sul cumulativo, oltre il contratto o su un SAL già fatturato non si collega mai da sola.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoCollegamentoSubappalti,
  },
  {
    id: "incassi-giroconti-banca",
    area: "Tesoreria",
    titolo: "Incassi e giroconti dalla banca",
    segue: "collegamento-documenti",
    dove: { to: "/azienda/tesoreria", etichetta: "Tesoreria", permesso: "canViewTesoreria" },
    cosaFa:
      "Quando un bonifico in entrata salda una fattura emessa senza dubbi — stesso cliente o IBAN verificato, numero e anno della fattura nella causale, importo uguale al residuo — registra l'incasso da solo. Fa lo stesso per i giroconti fra due conti dell'azienda.",
    daSpento: "Da spento il movimento certo ti viene proposto in tesoreria e lo confermi con un clic. Parziali, cumulativi e casi dubbi li decidi sempre tu.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoTesoreria,
  },
  {
    id: "bollette-utenze",
    area: "Bollette",
    titolo: "Bollette di luce e gas: utenza e commessa",
    segue: "collegamento-documenti",
    dove: { to: "/azienda/costi?tab=utenze", etichetta: "Utenze", permesso: "canViewCosts" },
    cosaFa:
      "Un giro del server legge le bollette arrivate: riconosce l'utenza dal POD o dal PDR (non dall'indirizzo), il periodo e l'importo, e distingue un doppione da un conguaglio o da una nota di credito. Se l'utenza è collegata a una commessa, ci mette il costo. Senza AI.",
    daSpento:
      "Da spento le bollette si leggono lo stesso, ma la commessa ti viene proposta e la confermi con un clic. Un possibile doppione non va mai sui costi finché non decidi tu (Costi → Utenze).",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoBollette,
  },
];

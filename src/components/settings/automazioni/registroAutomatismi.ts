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
import { AnteprimaRegistrazione } from "@/components/acquisti/AnteprimaRegistrazioneDialog";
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
}

/** L'ultimo controllo o esito: cosa ha fatto l'automatismo l'ultima volta, o cosa aspetta. */
export interface UltimoEsito {
  /** ISO, se c'è una data. */
  quando: string | null;
  testo: string;
  tono: "neutro" | "ok" | "attenzione" | "errore";
}

export interface Automatismo {
  /** Stabile nel tempo: serve ai test e agli indirizzi (#id). */
  id: string;
  /** L'area che lo possiede: Acquisti, Tesoreria, Subappalti, Rapportini… */
  area: string;
  titolo: string;
  /** Cosa fa, in una o due frasi da cantiere. */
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
  const { data = false, isLoading } = useCollegamentoAutomatico(companyId);
  const salva = useSalvaCollegamentoAutomatico(companyId);
  return { acceso: data, caricamento: isLoading, cambia: (v) => salva.mutate(v), salvataggio: salva.isPending };
}

/**
 * La registrazione automatica delle fatture ricevute ha un interruttore SUO, non quello comune
 * dei collegamenti: collegare due documenti è una cosa, far nascere una riga di costo in
 * contabilità è un'altra, e il titolare la accende dopo aver guardato l'anteprima.
 */
export function useStatoRegistrazione(companyId: string): StatoAutomatismo {
  const { data = false, isLoading } = useRegistrazioneAutomatica(companyId);
  const salva = useSalvaRegistrazioneAutomatica(companyId);
  return { acceso: data, caricamento: isLoading, cambia: (v) => salva.mutate(v), salvataggio: salva.isPending };
}

export const AUTOMATISMI: Automatismo[] = [
  {
    id: "registrazione-fatture-ricevute",
    area: "Fatture ricevute",
    titolo: "Registrazione automatica delle fatture ricevute",
    cosaFa:
      "Registra da sé la fattura solo quando non c'è niente da decidere: il fornitore è riconosciuto dalla partita IVA o dal codice fiscale (mai dal nome), il conto di costo è il suo o quello del suo tipo, la commessa è certa (l'ordine che hai scelto, o la catena bolla → ordine già confermata) oppure non ce n'è e per quel fornitore hai dichiarato che i costi sono spese generali, nessuna anomalia, nessuna verifica in attesa, importi che tornano. Niente AI. Note di credito, autofatture e fatture di subappalto non passano mai da qui.",
    daSpento:
      "Da spento registri tu, come sempre. Prima di accenderlo guarda l'anteprima: dice quante delle tue fatture passerebbero e, per le altre, il motivo del no. Una registrazione fatta dal sistema si disfa come una fatta a mano, e la riga di costo dice perché l'ha fatta.",
    useStato: useStatoRegistrazione,
    useUltimoEsito: useUltimaRegistrazioneAutomatica,
    Azione: AnteprimaRegistrazione,
  },
  {
    id: "collegamento-documenti",
    area: "Tutti i collegamenti",
    titolo: "Collegamento automatico dei documenti",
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
    cosaFa:
      "Quando arriva una fattura di un cedente che non è in rubrica, crea il fornitore da solo: una volta per partita IVA, anche se il nome è scritto in modi diversi, e mai per l'azienda stessa, un estero o un identificativo non valido. Il tipo lo mette solo se è certo (subappaltatore, luce e gas, banche…); il subappaltatore entra anche nel suo elenco. Segue l'interruttore del collegamento automatico.",
    daSpento: "Da spento non crea niente: il cedente compare in Fornitori → «Rivedi e crea», dove scegli tu quali creare.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoFornitoriDalleFatture,
  },
  {
    id: "subappalti-fattura-contratto-sal",
    area: "Subappalti",
    titolo: "Fattura del subappaltatore al suo contratto e SAL",
    cosaFa:
      "Quando arriva la fattura di un subappaltatore la collega al suo contratto e al SAL, se è certo: stessa partita IVA, SAL citato in fattura e già verificato, importo uguale al SAL (al periodo o al netto, con l'acconto già scalato). Lo fa un giro del server, senza AI. Segue l'interruttore del collegamento automatico.",
    daSpento:
      "Da spento la fattura ti viene proposta nella sua scheda e la colleghi con un clic. Una fattura sul cumulativo, oltre il contratto o su un SAL già fatturato non si collega mai da sola.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoCollegamentoSubappalti,
  },
  {
    id: "incassi-giroconti-banca",
    area: "Tesoreria",
    titolo: "Incassi e giroconti dalla banca",
    cosaFa:
      "Quando un bonifico in entrata salda una fattura emessa senza dubbi — stesso cliente o IBAN verificato, numero e anno della fattura nella causale, importo uguale al residuo — registra l'incasso da solo. Fa lo stesso per i giroconti fra due conti dell'azienda. Segue l'interruttore del collegamento automatico.",
    daSpento: "Da spento il movimento certo ti viene proposto in tesoreria e lo confermi con un clic. Parziali, cumulativi e casi dubbi li decidi sempre tu.",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoTesoreria,
  },
  {
    id: "bollette-utenze",
    area: "Bollette",
    titolo: "Bollette di luce e gas: utenza e commessa",
    cosaFa:
      "Un giro del server legge le bollette arrivate: riconosce l'utenza dal POD o dal PDR (non dall'indirizzo), il periodo e l'importo, e distingue un doppione da un conguaglio o da una nota di credito. Se l'utenza è collegata a una commessa, ci mette il costo. Senza AI. Segue l'interruttore del collegamento automatico.",
    daSpento:
      "Da spento le bollette si leggono lo stesso, ma la commessa ti viene proposta e la confermi con un clic. Un possibile doppione non va mai sui costi finché non decidi tu (Costi → Utenze).",
    useStato: useStatoCollegamento,
    useUltimoEsito: useUltimoEsitoBollette,
  },
];

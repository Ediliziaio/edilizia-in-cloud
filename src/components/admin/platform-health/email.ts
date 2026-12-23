/** Perché le email non partono: lettura degli invii delle ultime ore, senza React né database. */
import {
  CASELLE, CAUSE, causaEmail, DELL_ACCOUNT, eGuasto, GUASTI_DI_FILA, GUASTI_PER_MINUTI, messaggioEmail, type CausaEmail,
} from "../../../../supabase/functions/_shared/causeEmail";

export { CAUSE, causaEmail, eGuasto, GUASTI_DI_FILA, messaggioEmail, servizioEmail, type CausaEmail } from "../../../../supabase/functions/_shared/causeEmail";


export interface InvioFallito {
  provider: string | null;
  stream: string | null;
  sent_at: string;
  error_message: string | null;
  company_id: string | null;
  /** Serve solo a contare le persone: non va mai mostrato. */
  recipient: string;
}
export interface InvioRiuscito { provider: string | null; stream: string | null; sent_at: string }

export interface LetturaEmail {
  falliti: InvioFallito[];
  riusciti: InvioRiuscito[];
  /** Conteggi esatti dal database, anche quando le righe scaricate sono meno. */
  totaleFalliti: number;
  totaleRiusciti: number;
  /** Ultimo invio riuscito prima del periodo, per i servizi che nel periodo non ne hanno. */
  precedenti: InvioRiuscito[];
  /** Guasti più vecchi del periodo, per i servizi di piattaforma che nel periodo non riescono a spedire. Fuori dai conteggi. */
  vecchi: InvioFallito[];
  /** Vero se la ricerca prima del periodo non è riuscita: lo stato non si può dare per buono. */
  incompleto: boolean;
  al: string;
}

/** Fin dove si guarda indietro quando nel periodo non parte niente. */
export const GIORNI_INDIETRO = 30;
export const SERVIZI_PIATTAFORMA = ["elastic_email", "resend", "sendgrid", "brevo"];

export const tipoInvio = (stream: string | null) => stream === "marketing" ? "Marketing" : stream === "transactional" ? "Di servizio" : "Non indicato";

export interface Flusso {
  provider: string | null;
  stream: string | null;
  stato: "fermo" | "ripartito" | "errori" | "ok";
  /** I guasti del periodo che contano per lo stato: per un servizio fermo solo quelli dopo l'ultimo invio riuscito. */
  guasti: InvioFallito[];
  /** Il guasto è cominciato prima del periodo. */
  daPrima: boolean;
  causa: CausaEmail;
  ultimoOk: string | null;
}

export interface CausaRiga {
  provider: string | null;
  causa: CausaEmail;
  volte: number;
  persone: number;
  aziende: number;
  flussi: Array<string | null>;
  primo: string;
  ultimo: string;
  messaggio: string;
}

export interface ServizioRiga {
  provider: string | null;
  partite: number;
  fallite: number;
  ultimoOk: string | null;
  ultimoKo: string | null;
  stato: Flusso["stato"];
  /** Per un servizio fermo su cui nel periodo nessuno ha spedito: la sola cosa da dire. */
  nota?: string;
}

const piuRecente = (a: string | null, b: string) => !a || Date.parse(b) > Date.parse(a) ? b : a;
export const persone = (righe: InvioFallito[]) => new Set(righe.map((r) => r.recipient.trim().toLowerCase())).size;
const aziende = (righe: InvioFallito[]) => new Set(righe.map((r) => r.company_id ?? "piattaforma")).size;
export const chiaveFlusso = (r: { provider: string | null; stream: string | null }) => (r.provider ?? "") + "|" + (r.stream ?? "");

function raggruppa<T>(righe: T[], chiave: (riga: T) => string) {
  const gruppi = new Map<string, T[]>();
  for (const riga of righe) {
    const nome = chiave(riga);
    const gruppo = gruppi.get(nome);
    if (gruppo) gruppo.push(riga);
    else gruppi.set(nome, [riga]);
  }
  return [...gruppi.values()];
}

/** La causa da mostrare: quella dell'account se c'è, altrimenti la più frequente. */
function causaPrincipale(righe: InvioFallito[]): CausaEmail {
  const cause = raggruppa(righe.map((r) => causaEmail(r.error_message)), (c) => c)
    .sort((a, b) => Number(DELL_ACCOUNT.has(b[0])) - Number(DELL_ACCOUNT.has(a[0])) || b.length - a.length);
  return cause[0]?.[0] ?? "altro";
}

/** Stato di ogni coppia servizio + tipo di invio: il marketing può essere fermo mentre il resto parte. */
export function flussiEmail({ falliti, riusciti, precedenti, vecchi }: LetturaEmail): Flusso[] {
  const ultimoOk = new Map<string, string>();
  for (const riga of [...riusciti, ...precedenti]) ultimoOk.set(chiaveFlusso(riga), piuRecente(ultimoOk.get(chiaveFlusso(riga)) ?? null, riga.sent_at));
  const prima = new Set(vecchi);

  return raggruppa<InvioFallito>([...falliti, ...vecchi].filter((r) => eGuasto(causaEmail(r.error_message))), chiaveFlusso).map((guasti) => {
    const { provider, stream } = guasti[0];
    const ok = ultimoOk.get(chiaveFlusso(guasti[0])) ?? null;
    const dopo = ok ? guasti.filter((r) => Date.parse(r.sent_at) > Date.parse(ok)) : guasti;
    const casella = provider != null && CASELLE.has(provider);
    const dellAccount = (righe: InvioFallito[]) => !casella && righe.some((r) => DELL_ACCOUNT.has(causaEmail(r.error_message)));
    // Caselle e domini sono di una sola azienda: per parlare di servizio fermo ne servono almeno due.
    const locali = casella || dopo.every((r) => causaEmail(r.error_message) === "dominio");
    const orari = dopo.map((r) => Date.parse(r.sent_at));
    const durano = orari.reduce((m, o) => Math.max(m, o), -Infinity) - orari.reduce((m, o) => Math.min(m, o), Infinity) >= GUASTI_PER_MINUTI * 60_000;
    const fermo = dellAccount(dopo) || (dopo.length >= GUASTI_DI_FILA && durano && (!locali || aziende(dopo) > 1));
    const nelPeriodo = guasti.filter((r) => !prima.has(r));
    const rilevante = dellAccount(nelPeriodo) || nelPeriodo.length >= GUASTI_DI_FILA;
    const stato = fermo ? "fermo" : !rilevante ? "ok" : dopo.length === 0 ? "ripartito" : "errori";
    const contati = fermo ? dopo : guasti;
    return {
      provider, stream, stato, guasti: contati.filter((r) => !prima.has(r)), daPrima: contati.some((r) => prima.has(r)),
      causa: causaPrincipale(contati), ultimoOk: ok,
    };
  });
}

const gravitaStato: Record<Flusso["stato"], number> = { fermo: 0, errori: 1, ripartito: 2, ok: 3 };

export function riepilogoEmail(lettura: LetturaEmail) {
  const flussi = flussiEmail(lettura);
  // Partite e non partite arrivano da due letture diverse: ognuna porta il suo esito.
  const invii = [
    ...lettura.falliti.map(({ provider, sent_at }) => ({ provider, sent_at, ok: false })),
    ...lettura.riusciti.map(({ provider, sent_at }) => ({ provider, sent_at, ok: true })),
  ];
  const servizi: ServizioRiga[] = raggruppa(invii, (r) => r.provider ?? "")
    .map((righe) => {
      const provider = righe[0].provider;
      const riga: ServizioRiga = { provider, partite: 0, fallite: 0, ultimoOk: null, ultimoKo: null, stato: "ok" };
      for (const invio of righe) {
        if (invio.ok) { riga.partite += 1; riga.ultimoOk = piuRecente(riga.ultimoOk, invio.sent_at); }
        else { riga.fallite += 1; riga.ultimoKo = piuRecente(riga.ultimoKo, invio.sent_at); }
      }
      for (const riuscito of lettura.precedenti.filter((r) => r.provider === provider)) riga.ultimoOk = piuRecente(riga.ultimoOk, riuscito.sent_at);
      riga.stato = flussi.filter((f) => f.provider === provider).map((f) => f.stato).sort((a, b) => gravitaStato[a] - gravitaStato[b])[0] ?? "ok";
      return riga;
    });
  // Un servizio fermo su cui nessuno spedisce non ha righe nel periodo, ma deve comparire lo stesso.
  for (const flusso of flussi) {
    if (flusso.stato !== "fermo") continue;
    let riga = servizi.find((r) => r.provider === flusso.provider);
    if (riga && riga.partite + riga.fallite > 0) continue;
    if (!riga) {
      riga = { provider: flusso.provider, partite: 0, fallite: 0, ultimoOk: null, ultimoKo: null, stato: "fermo" };
      servizi.push(riga);
    }
    if (flusso.ultimoOk) riga.ultimoOk = piuRecente(riga.ultimoOk, flusso.ultimoOk);
    for (const vecchio of lettura.vecchi.filter((r) => r.provider === flusso.provider)) riga.ultimoKo = piuRecente(riga.ultimoKo, vecchio.sent_at);
    riga.nota = CAUSE[flusso.causa].causa + " " + CAUSE[flusso.causa].rimedio;
  }
  servizi.sort((a, b) => gravitaStato[a.stato] - gravitaStato[b.stato] || b.partite + b.fallite - a.partite - a.fallite);

  const cause: CausaRiga[] = raggruppa(lettura.falliti, (r) => (r.provider ?? "") + "|" + causaEmail(r.error_message)).map((righe) => {
    const ordinate = [...righe].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at));
    const ultima = ordinate[ordinate.length - 1];
    return {
      provider: ultima.provider, causa: causaEmail(ultima.error_message), volte: righe.length, persone: persone(righe), aziende: aziende(righe),
      flussi: [...new Set(righe.map((r) => r.stream))], primo: ordinate[0].sent_at, ultimo: ultima.sent_at, messaggio: messaggioEmail(ultima.error_message),
    };
  }).sort((a, b) => Number(eGuasto(b.causa)) - Number(eGuasto(a.causa)) || b.volte - a.volte);

  return {
    partite: lettura.totaleRiusciti,
    fallite: lettura.totaleFalliti,
    vuoto: lettura.totaleRiusciti + lettura.totaleFalliti === 0,
    incompleto: lettura.incompleto,
    troncato: lettura.falliti.length < lettura.totaleFalliti || lettura.riusciti.length < lettura.totaleRiusciti,
    servizi,
    cause,
    al: lettura.al,
  };
}
export type RiepilogoEmail = ReturnType<typeof riepilogoEmail>;

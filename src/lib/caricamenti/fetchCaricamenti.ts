import { caricaAPezzi, PEZZO, PezziRifiutati } from "./aPezzi";
import { segnaCaricamento, togliCaricamento } from "./registro";
import { tornaLaRete } from "./rete";

const TENTATIVI = 3;
/** Un invio breve finisce prima che l'indicatore serva a qualcosa. */
const MOSTRA_DOPO_MS = 1500;

const pronta = (corpo: unknown, stato = 200) => new Response(JSON.stringify(corpo), { status: stato, headers: { "content-type": "application/json" } });

/** Solo `storage.from(…).upload/update`: firme, elenchi, spostamenti e link firmati passano intatti. */
function invioDiFile(input: RequestInfo | URL, init?: RequestInit) {
  const metodo = init?.method?.toUpperCase();
  if ((metodo !== "POST" && metodo !== "PUT") || input instanceof Request) return null;
  const url = String(input).split(/[?#]/, 1)[0];
  const m = url.match(/^(.*)\/storage\/v1\/object\/(?!(?:sign|list|list-v2|move|copy|info|upload|public|authenticated)\/)([^/]+)\/(.+)$/);
  if (!m) return null;
  const corpo = init?.body;
  let file: Blob | null = corpo instanceof Blob ? corpo : null;
  let conMetadati = false;
  if (corpo instanceof FormData) {
    conMetadati = corpo.has("metadata");
    corpo.forEach((v) => { if (typeof v !== "string") file = v; });
  }
  if (!file) return null;
  const testata = Object.fromEntries(new Headers(init?.headers).entries());
  let percorso: string;
  try { percorso = decodeURIComponent(m[3]); } catch { return null; }
  return { base: m[1], bucket: decodeURIComponent(m[2]), percorso, file: file as Blob, testata, conMetadati, sovrascrivi: metodo === "PUT" || testata["x-upsert"] === "true" };
}

async function giaPresente(r: Response) {
  if (r.status !== 400 && r.status !== 409) return false;
  const corpo = await r.clone().json().catch((): null => null) as { error?: string; code?: string; message?: string } | null;
  return /^(Duplicate|ResourceAlreadyExists|KeyAlreadyExists)$/i.test(corpo?.code ?? corpo?.error ?? "") || /already exists/i.test(corpo?.message ?? "");
}

/**
 * Ogni file che parte dal gestionale, da qualunque pagina, passa di qui (31/12/2026): si può fermare dall'indicatore,
 * se la rete cade a metà riparte da solo e, sopra i 6 MB, riparte dal punto in cui era arrivato.
 *
 * Chi parte già senza rete riceve l'errore subito, come prima: le pagine di cantiere mettono il file nella loro coda
 * sul telefono, che è meglio di un'attesa.
 */
export function creaFetchCaricamenti(esegui: typeof fetch): typeof fetch {
  return async (input, init) => {
    const invio = invioDiFile(input, init);
    if (!invio || !navigator.onLine) return esegui(input, init);

    const { file } = invio;
    const id = crypto.randomUUID();
    const nome = (file as File).name && (file as File).name !== "blob" ? (file as File).name : invio.percorso.split("/").pop() ?? "File";
    const interruttore = new AbortController();
    const esterno = init?.signal;
    const daFuori = () => interruttore.abort(esterno?.reason);
    if (esterno?.aborted) daFuori(); else esterno?.addEventListener("abort", daFuori, { once: true });
    const segnale = interruttore.signal;

    let forseArrivato = false;
    let visibile = false;
    let stato: { percentuale: number | null; stato: "invio" | "rete" } = { percentuale: null, stato: "invio" };
    const annulla = () => interruttore.abort(new DOMException("Caricamento interrotto", "AbortError"));
    const segna = (modifica: Partial<typeof stato>) => {
      stato = { ...stato, ...modifica };
      if (visibile) segnaCaricamento(id, { nome, byte: file.size, annulla, ...stato });
    };
    const mostra = setTimeout(() => { visibile = true; segna({}); }, MOSTRA_DOPO_MS);

    try {
      if (file.size > PEZZO && !invio.conMetadati && !invio.percorso.includes("//")) {
        const { authorization, apikey } = invio.testata;
        try {
          await caricaAPezzi({
            ...invio, segnale,
            intestazioni: async () => ({ ...(authorization ? { authorization } : {}), ...(apikey ? { apikey } : {}) }),
            progresso: (percentuale) => segna({ percentuale, stato: "invio" }),
            inAttesaDiRete: () => segna({ stato: "rete" }),
          });
          return pronta({ Id: "", Key: `${invio.bucket}/${invio.percorso}` });
        } catch (errore) {
          if (!(errore instanceof PezziRifiutati)) throw errore;
          forseArrivato = errore.forseArrivato;
          segna({ percentuale: null });
        }
      }
      for (let tentativo = 1; ; tentativo++) {
        try {
          const risposta = await esegui(input, { ...init, signal: segnale });
          // Il giro prima può essere arrivato in fondo senza che ne tornasse la risposta.
          return (tentativo > 1 || forseArrivato) && await giaPresente(risposta) ? pronta({ Id: "", Key: `${invio.bucket}/${invio.percorso}` }) : risposta;
        } catch (errore) {
          if (segnale.aborted || navigator.onLine || tentativo >= TENTATIVI) throw errore;
          segna({ stato: "rete" });
          if (!(await tornaLaRete(segnale))) throw segnale.aborted ? segnale.reason : errore;
          segna({ stato: "invio" });
        }
      }
    } finally {
      clearTimeout(mostra);
      esterno?.removeEventListener("abort", daFuori);
      togliCaricamento(id);
    }
  };
}

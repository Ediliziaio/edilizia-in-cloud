/** Mantiene la stessa chiave quando la risposta di una registrazione va persa. */
const inMemoria = new Map<string, string>();
const prefisso = "eic-incasso-pendente:";

export function chiaveIncasso(contenuto: unknown): { id: string; completa: () => void } {
  const fingerprint = JSON.stringify(contenuto);
  const storageKey = prefisso + fingerprint;
  let id = inMemoria.get(storageKey);
  try { id ??= sessionStorage.getItem(storageKey) ?? undefined; } catch { /* sessione non disponibile */ }
  if (!id) {
    id = crypto.randomUUID();
    inMemoria.set(storageKey, id);
    try { sessionStorage.setItem(storageKey, id); } catch { /* la memoria copre la sessione corrente */ }
  }
  const attesa = id;
  return { id, completa: () => {
    if (inMemoria.get(storageKey) === attesa) inMemoria.delete(storageKey);
    try { if (sessionStorage.getItem(storageKey) === attesa) sessionStorage.removeItem(storageKey); } catch { /* nessuno storage */ }
  } };
}

type Recupero = (args: { p_company: string; p_doc: string; p_key: string }, fingerprint: string) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
type Pendente = { fingerprint: string; id: string };
const pendenti = new Map<string, Pendente>();

// Il recupero può attendere la rete: una seconda preparazione dello stesso
// documento deve leggere la richiesta che la prima ha appena sostituito.
const preparazioni = new Map<string, Promise<OperazioneGiaRegistrata | null>>();
const identiche = new Map<string, Map<string, Promise<unknown>>>();
function inOrdine<T>(scope: string, operazione: () => Promise<T>, fingerprint?: string): Promise<T> {
  const uguale = fingerprint === undefined ? undefined : identiche.get(scope)?.get(fingerprint);
  if (uguale) return uguale as Promise<T>;
  const risultato = (preparazioni.get(scope) ?? Promise.resolve(null)).then(blocco => {
    if (blocco) throw blocco;
    return operazione();
  });
  // Il recupero di un pagamento già registrato invalida anche gli altri
  // importi già accodati: nessuno ha ancora potuto aggiornare il saldo.
  const conclusa = risultato.then(
    (esito): OperazioneGiaRegistrata | null => esito === "registrato" ? new OperazioneGiaRegistrata() : null,
    (errore): OperazioneGiaRegistrata | null => errore instanceof OperazioneGiaRegistrata ? errore : null,
  );
  preparazioni.set(scope, conclusa);
  if (fingerprint !== undefined) {
    const ambito = identiche.get(scope) ?? new Map<string, Promise<unknown>>();
    ambito.set(fingerprint, risultato);
    identiche.set(scope, ambito);
  }
  void conclusa.then(() => {
    if (preparazioni.get(scope) === conclusa) preparazioni.delete(scope);
    if (fingerprint !== undefined && identiche.get(scope)?.get(fingerprint) === risultato) {
      const ambito = identiche.get(scope)!;
      ambito.delete(fingerprint);
      if (!ambito.size) identiche.delete(scope);
    }
  });
  return risultato;
}

type RecuperaOperazione = (id: string) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
const chiaveDeposito = (contesto: readonly string[]) => `eic-operazione-pendente:${JSON.stringify(contesto)}`;

export class OperazioneGiaRegistrata extends Error {
  constructor(messaggio = "La richiesta precedente è già stata registrata. Aggiorna i dati prima di proseguire.") {
    super(messaggio);
  }
}

function leggiOperazione(chiave: string): Pendente | null {
  const salvato = sessionStorage.getItem(chiave);
  if (!salvato) return null;
  const record = JSON.parse(salvato) as Partial<Pendente> | null;
  if (!record || typeof record.id !== "string" || typeof record.fingerprint !== "string") {
    throw new Error("Dati della richiesta precedente non leggibili.");
  }
  return { id: record.id, fingerprint: record.fingerprint };
}

export function haOperazionePendente(contesto: readonly string[]): boolean {
  try { return !!sessionStorage.getItem(chiaveDeposito(contesto)); }
  catch { return false; }
}

async function recuperaOperazione(contesto: readonly string[], recupera: RecuperaOperazione) {
  const chiave = chiaveDeposito(contesto);
  const precedente = leggiOperazione(chiave);
  if (!precedente) return "non_registrato";
  const { data, error } = await recupera(precedente.id);
  if (error || (data !== "registrato" && data !== "non_registrato")) {
    throw new Error(error?.message ?? "Esito della richiesta precedente ancora da verificare.");
  }
  if (leggiOperazione(chiave)?.id === precedente.id) sessionStorage.removeItem(chiave);
  return data;
}

export function recuperaOperazionePendente(contesto: readonly string[], recupera: RecuperaOperazione) {
  return inOrdine(chiaveDeposito(contesto), () => recuperaOperazione(contesto, recupera));
}

/** Controlla la richiesta precedente prima che una modifica al modulo possa generare un altro invio. */
export async function preparaChiaveOperazione(contesto: readonly string[], contenuto: unknown, recupera: RecuperaOperazione) {
  const chiave = chiaveDeposito(contesto);
  return inOrdine(chiave, async () => {
    const fingerprint = JSON.stringify(contenuto);
    let precedente = leggiOperazione(chiave);
    if (precedente && precedente.fingerprint !== fingerprint) {
      const esito = await recuperaOperazione(contesto, recupera);
      if (esito === "registrato") throw new OperazioneGiaRegistrata();
      precedente = leggiOperazione(chiave);
      if (precedente && precedente.fingerprint !== fingerprint) throw new Error("Un’altra richiesta è già in corso.");
    }
    const id = precedente?.id ?? crypto.randomUUID();
    sessionStorage.setItem(chiave, JSON.stringify({ id, fingerprint }));
    return { id, completa: () => { if (leggiOperazione(chiave)?.id === id) sessionStorage.removeItem(chiave); } };
  }, JSON.stringify(contenuto));
}

/** Recupera o sigilla l'operazione precedente prima di accettare dati diversi. */
export async function preparaChiaveIncasso(company: string, documento: string, contenuto: unknown, recupera: Recupero) {
  const scope = `eic-incasso-documento:${company}:${documento}`;
  return inOrdine(scope, async () => {
    const fingerprint = JSON.stringify(contenuto);
    let pendente = pendenti.get(scope);
    let salvato: string | null;
    try { salvato = sessionStorage.getItem(scope); } catch { throw new Error("Impossibile conservare la richiesta: abilita l’archiviazione della sessione."); }
    if (!pendente && salvato) {
      let parsed: unknown;
      try { parsed = JSON.parse(salvato); } catch { throw new Error("Dati dell'incasso precedente non leggibili."); }
      if (!parsed || typeof parsed !== "object" || typeof (parsed as Pendente).id !== "string" || typeof (parsed as Pendente).fingerprint !== "string") throw new Error("Dati dell'incasso precedente non leggibili.");
      pendente = parsed as Pendente;
    }
    const elimina = (atteso: string) => {
      if (pendenti.get(scope)?.id === atteso) pendenti.delete(scope);
      try {
        const attuale = sessionStorage.getItem(scope);
        if (attuale && (JSON.parse(attuale) as Pendente).id === atteso) sessionStorage.removeItem(scope);
      } catch { /* nessuno storage */ }
    };
    if (pendente && pendente.fingerprint !== fingerprint) {
      const { data, error } = await recupera({ p_company: company, p_doc: documento, p_key: pendente.id }, pendente.fingerprint);
      if (error || (data !== "registrato" && data !== "non_registrato")) throw new Error(error?.message || "Incasso precedente da verificare prima di proseguire.");
      elimina(pendente.id);
      if (data === "registrato") throw new OperazioneGiaRegistrata("L'incasso precedente è stato registrato. Aggiorna la fattura e verifica il saldo prima di proseguire.");
      pendente = undefined;
    }
    if (!pendente) pendente = { fingerprint, id: crypto.randomUUID() };
    pendenti.set(scope, pendente);
    try { sessionStorage.setItem(scope, JSON.stringify(pendente)); } catch { pendenti.delete(scope); throw new Error("Impossibile conservare la richiesta: abilita l’archiviazione della sessione."); }
    const id = pendente.id;
    return { id, completa: () => elimina(id) };
  }, JSON.stringify(contenuto));
}


type RpcRecupero = (nome: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
/** Sceglie il registro dell'operazione salvata, non quello del nuovo tentativo. */
export function recuperaRichiestaPrecedente(rpc: RpcRecupero, args: { p_company: string; p_doc: string; p_key: string }, fingerprint: string) {
  let precedente: { tipo?: string; sorgente?: string };
  try { precedente = JSON.parse(fingerprint); } catch { throw new Error("Dati dell'incasso precedente non leggibili."); }
  if (precedente.tipo === "banca" || precedente.tipo === "parlante" || precedente.tipo === "effetto") {
    if (!precedente.sorgente) throw new Error("Dati dell'incasso precedente non leggibili.");
    return rpc("recupera_operazione_quote_pendente", { p_tipo: precedente.tipo, p_sorgente: precedente.sorgente, p_documento: args.p_doc, p_chiave: args.p_key });
  }
  return rpc("recupera_incasso_pendente", args);
}

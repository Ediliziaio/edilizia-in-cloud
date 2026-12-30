import { CHIAVE_APERTA, CHIAVE_FINITA, type Visita } from "./visita";

/**
 * Che cosa può uscire dal browser durante «Vedi come».
 *
 * La sola lettura vera la impone il database. Qui si fermano le strade che non passano dal database e che
 * risponderebbero all'amministratore, non alla persona: edge function, file, accessi, tempo reale.
 */
export type Strada = "passa" | "visita" | "file" | "utente" | "uscita" | "vietata";

export function strada(url: URL, metodo: string, base: string): Strada {
  const lettura = metodo === "GET" || metodo === "HEAD";
  if (url.origin !== new URL(base).origin) return lettura ? "passa" : "vietata";
  const p = url.pathname;
  if (p.startsWith("/rest/v1/")) return lettura || (metodo === "POST" && p.startsWith("/rest/v1/rpc/")) ? "visita" : "vietata";
  if (p === "/auth/v1/user" && lettura) return "utente";
  if (p === "/auth/v1/logout") return "uscita";
  if (p.startsWith("/storage/v1/")) {
    if (lettura && /^\/storage\/v1\/(object|render\/image)\/(public|sign)\//.test(p)) return "passa";
    return fileRichiesti(url, metodo) ? "file" : "vietata";
  }
  // La pagina e i suoi pezzi, quando app e Supabase stanno sullo stesso indirizzo (prove in locale).
  return /^\/(auth|functions|realtime|graphql)\/v1/.test(p) || !lettura ? "vietata" : "passa";
}

/** `percorsi` nullo: sono nel corpo della richiesta (firma di più file insieme). */
export function fileRichiesti(url: URL, metodo: string): { bucket: string; percorsi: string[] | null } | null {
  const pezzi = url.pathname.split("/").slice(3).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (metodo === "POST") {
    if (pezzi[0] !== "object" || pezzi[1] !== "sign" || !pezzi[2]) return null;
    return { bucket: pezzi[2], percorsi: pezzi.length > 3 ? [pezzi.slice(3).join("/")] : null };
  }
  if (metodo !== "GET" && metodo !== "HEAD") return null;
  const resto = pezzi[0] === "render" && pezzi[1] === "image" ? pezzi.slice(2) : pezzi[0] === "object" ? pezzi.slice(1) : [];
  while (["authenticated", "info"].includes(resto[0])) resto.shift();
  return resto.length > 1 ? { bucket: resto[0], percorsi: [resto.slice(1).join("/")] } : null;
}

const json = (stato: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status: stato, headers: { "content-type": "application/json" } });

let chiudi: ((motivo: string) => void) | null = null;
/** «Esci» della fascia. */
export function esciDallaVisita(motivo = "uscita"): void { chiudi?.(motivo); }

export function installaGuardia(visita: Visita, base: string, chiave: string): void {
  const fetchVero = window.fetch.bind(window);
  const intestazioni = { apikey: chiave, authorization: `Bearer ${visita.token}`, "content-type": "application/json" };
  const conVisita = { ...intestazioni, "x-visita": `${visita.id}.${visita.segreto}` };
  const rpc = (nome: string, corpo: unknown, headers: Record<string, string>, keepalive = false) =>
    fetchVero(`${base}/rest/v1/rpc/${nome}`, { method: "POST", headers, body: JSON.stringify(corpo), keepalive });

  // Su una ricarica il browser può troncare la richiesta di chiusura: la rifà la pagina che torna (dopo.ts).
  try { visita.memoriaVera?.setItem(CHIAVE_APERTA, visita.id); } catch { /* si chiude da sola alla scadenza */ }
  let finita = false;
  function finisci(motivo: string, torna = true) {
    if (finita) return;
    finita = true;
    try { visita.memoriaVera?.setItem(CHIAVE_FINITA, motivo); } catch { /* senza memoria manca solo l'avviso */ }
    // Senza l'intestazione: la visita da dentro non può scrivere nemmeno la propria fine.
    void rpc("visita_termina", { p_visita: visita.id }, intestazioni, true).catch((): void => undefined);
    if (torna) window.location.replace(visita.ritorno);
  }
  chiudi = finisci;
  // Una pagina che si sta chiudendo non deve mostrare errori né dati: le richieste restano in sospeso.
  const sospesa = () => new Promise<never>(() => {});

  // Prima di leggere qualunque cosa si chiede al database chi siamo. Se il cambio d'identità non è attivo
  // risponderebbe all'amministratore, e la pagina mostrerebbe i SUOI dati sotto il nome di un altro.
  let verifica: Promise<boolean> | null = null;
  const verificata = () => (verifica ??= rpc("visita_stato", {}, conVisita)
    .then(async (r: Response) => {
      const stato = r.ok ? await r.json() : null;
      return stato?.persona === visita.personaId && stato.in_visita === true && stato.sola_lettura === true;
    })
    .catch(() => false));

  async function daDatabase(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (finita) return sospesa();
    if (!(await verificata())) { finisci("non_riuscita"); return sospesa(); }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set("x-visita", conVisita["x-visita"]);
    const r = await fetchVero(input, { ...init, headers });
    if (r.ok) return r;
    const corpo = await r.clone().json().catch((): null => null);
    if (r.status === 401 || corpo?.message === "VISITA_FINITA") { finisci("scaduta"); return sospesa(); }
    if (corpo?.code === "25006") return json(403, { ...corpo, message: visita.testi.bloccato });
    return r;
  }

  async function file(url: URL, metodo: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (finita) return sospesa();
    const chiesti = fileRichiesti(url, metodo)!;
    const corpo = chiesti.percorsi ? null
      : JSON.parse(String(init?.body ?? (input instanceof Request ? await input.clone().text() : "{}"))) as { paths?: string[] };
    const percorsi = chiesti.percorsi ?? corpo?.paths ?? [];
    const r = await daDatabase(`${base}/rest/v1/rpc/visita_file_leggibili`,
      { method: "POST", headers: intestazioni, body: JSON.stringify({ p_bucket: chiesti.bucket, p_percorsi: percorsi }) });
    const leggibili = new Set<string>(r.ok ? await r.json() : []);
    if (chiesti.percorsi) {
      return leggibili.has(percorsi[0]) ? fetchVero(input, init) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    const buoni = percorsi.filter((x) => leggibili.has(x));
    let firmati: { path: string }[] = [];
    if (buoni.length) {
      const risposta = await fetchVero(url, { method: "POST", headers: intestazioni, body: JSON.stringify({ ...corpo, paths: buoni }) });
      if (!risposta.ok) return risposta;
      firmati = await risposta.json();
    }
    // Stesso ordine e stessa forma che Supabase usa per un file che non si può aprire.
    return json(200, percorsi.map((path) => firmati.find((f) => f.path === path)
      ?? { path, signedURL: null as string | null, error: "Either the object does not exist or you do not have access to it" }));
  }

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.protocol === "blob:" || url.protocol === "data:") return fetchVero(input, init);
    const metodo = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    switch (strada(url, metodo, base)) {
      case "passa": return fetchVero(input, init);
      case "visita": return daDatabase(input, init);
      case "file": return file(url, metodo, input, init);
      case "utente": return Promise.resolve(json(200, visita.utente));
      case "uscita": finisci("uscita"); return sospesa();
      default: return Promise.resolve(json(403, { code: "VISITA", error: visita.testi.bloccato, message: visita.testi.bloccato }));
    }
  };

  const apriXhr = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, metodo: string, url: string | URL, ...altro: unknown[]) {
    if (strada(new URL(String(url), window.location.href), metodo.toUpperCase(), base) !== "passa") throw new Error(visita.testi.bloccato);
    return (apriXhr as (...a: unknown[]) => void).call(this, metodo, url, ...altro);
  } as typeof XMLHttpRequest.prototype.open;
  navigator.sendBeacon = () => true;
  // Il tempo reale si apre col token dell'amministratore: gli arriverebbero le SUE righe.
  window.WebSocket = class extends EventTarget {
    static readonly CONNECTING = 0; static readonly OPEN = 1; static readonly CLOSING = 2; static readonly CLOSED = 3;
    readyState = 0; binaryType = "blob"; bufferedAmount = 0; onopen: unknown = null; onclose: unknown = null; onerror: unknown = null; onmessage: unknown = null;
    constructor(readonly url: string) { super(); }
    send() { /* mai collegato */ }
    close() { this.readyState = 3; }
  } as unknown as typeof WebSocket;

  // Un'altra scheda sarebbe di nuovo dell'amministratore, senza fascia: le pagine dell'app si aprono qui.
  const apriQui = (href: string): boolean => {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin || !/^\/(azienda|campo)(\/|$)/.test(url.pathname)) return false;
    window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    return true;
  };
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (a && (a.target === "_blank" || e.metaKey || e.ctrlKey) && apriQui(a.href)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  const apriVero = window.open.bind(window);
  window.open = (url?: string | URL, ...altro: string[]) => (url && apriQui(String(url)) ? window : apriVero(url, ...altro));

  const controllaFine = () => { if (Date.now() >= visita.fine) finisci("scaduta"); };
  window.setInterval(controllaFine, 10_000);
  document.addEventListener("visibilitychange", controllaFine);
  // Ricaricare, tornare indietro o chiudere la scheda è uscire. Una pagina ripescata intera dalla memoria si ricarica.
  window.addEventListener("pagehide", () => finisci("uscita", false));
  window.addEventListener("pageshow", (e) => { if (e.persisted) window.location.replace(visita.ritorno); });
}

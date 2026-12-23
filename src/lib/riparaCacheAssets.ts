// Durante un deploy un file di /assets-* può rispondere con la pagina HTML (200):
// il browser se la tiene per ore e nessun ricaricamento la toglie. Qui si cercano
// i file rimasti così e si riscaricano saltando la cache (`cache: "reload"`,
// che sovrascrive la copia sbagliata). Vedi scripts/genera-routes-cloudflare.mjs.
const PERCORSO_ASSET = /^\/assets[\w-]*\/[^?#]+\.(?:js|mjs|css)$/;
const MASSIMO_FILE = 600;
const IN_PARALLELO = 8;
const falliti = new Set<string>();

/** Indirizzo senza query (è quello che il browser ha salvato), o null se non è un nostro asset. */
function indirizzoAsset(valore: string, base: string): string | null {
  try {
    const url = new URL(valore, base);
    if (url.origin !== new URL(window.location.href).origin || !PERCORSO_ASSET.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}

export function annotaAssetFallito(errore: unknown) {
  const messaggio = String((errore as { message?: unknown } | null)?.message ?? "");
  // Chrome/Edge scrivono l'indirizzo intero, «Unable to preload CSS for» solo il percorso.
  for (const trovato of messaggio.match(/(?:https?:\/\/|\/assets)[^\s'"<>)]+/g) ?? []) {
    const url = indirizzoAsset(trovato, window.location.href);
    if (url) falliti.add(url);
  }
}

/** Da dove partire: il file fallito e tutto ciò che la pagina ha già chiesto. */
export function assetDaControllare(): string[] {
  const visti = [...falliti];
  try {
    document.querySelectorAll("script[src], link[href]").forEach((nodo) => {
      visti.push(nodo.getAttribute("src") ?? nodo.getAttribute("href") ?? "");
    });
    visti.push(...performance.getEntriesByType("resource").map((voce) => voce.name));
  } catch { /* Resta l'elenco dei falliti. */ }
  return [...new Set(visti.map((v) => indirizzoAsset(v, window.location.href)).filter((v): v is string => !!v))];
}

/** Gli import statici di un chunk: uno di loro può essere quello rotto. */
function dipendenze(codice: string, base: string): string[] {
  const trovati: string[] = [];
  for (const m of codice.matchAll(/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+)["']/g)) {
    const url = indirizzoAsset(m[1], base);
    if (url) trovati.push(url);
  }
  return trovati;
}

/** Controlla dalla cache (gratis per i file sani) e riscarica solo quelli sbagliati. */
export async function riparaCacheAssets(iniziali: string[], scadenza: AbortSignal): Promise<void> {
  const coda = iniziali.slice(0, MASSIMO_FILE);
  const inCoda = new Set(coda);
  const sbagliata = (r: Response) => (r.headers.get("content-type") ?? "").includes("text/html");
  const controlla = async (url: string) => {
    let risposta = await fetch(url, { signal: scadenza });
    if (sbagliata(risposta) || !risposta.ok) risposta = await fetch(url, { cache: "reload", signal: scadenza });
    if (!risposta.ok || sbagliata(risposta) || !/\.m?js$/.test(url)) return;
    for (const figlio of dipendenze(await risposta.text(), url)) {
      if (inCoda.size >= MASSIMO_FILE || inCoda.has(figlio)) continue;
      inCoda.add(figlio);
      coda.push(figlio);
    }
  };
  const attivi = new Set<Promise<void>>();
  while ((coda.length || attivi.size) && !scadenza.aborted) {
    while (coda.length && attivi.size < IN_PARALLELO) {
      const lavoro: Promise<void> = controlla(coda.shift()!).catch(() => {}).finally(() => attivi.delete(lavoro));
      attivi.add(lavoro);
    }
    await Promise.race(attivi);
  }
}

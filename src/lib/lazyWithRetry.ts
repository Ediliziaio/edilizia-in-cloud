import { lazy } from "react";
import type { ComponentType, LazyExoticComponent } from "react";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

// Durante la finestra di propagazione di un deploy Cloudflare l'HTML nuovo può
// arrivare prima dei chunk → l'import dinamico fallisce. Chrome inoltre
// memoizza il fallimento nella memory cache del renderer: retry dello stesso
// URL, reload e perfino tab nuove dello stesso sito continuano a fallire
// (verificato live l'11/06/2026 su www.ediliziaincloud.com). L'unico bypass
// client-side è ri-importare lo STESSO chunk con una query diversa.
const RETRY_DELAYS_MS = [1200, 3500];

// Non azzerare per import non correlati: il layout può caricarsi mentre la
// pagina continua a fallire, altrimenti i tre reload diventano infiniti.
const CHUNK_RELOAD_KEY = "_chunk_err_reload_v2";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Chrome/Edge includono l'URL fallito nel messaggio ("Failed to fetch
// dynamically imported module: https://…/Pagina-Hash.js"); Safari/Firefox no
// → per loro si ritenta la factory originale, che non memoizza il fallimento.
export function failedChunkUrl(err: unknown): string | null {
  const msg = testoGrezzoErrore(err);
  const match = msg.match(/https?:\/\/[^\s'"<>\)]+/);
  if (!match) return null;
  try {
    const url = new URL(match[0]);
    // Include i moduli sorgente Vite e conserva query/hash dell'URL originale.
    if (!/\.(?:[cm]?js|jsx|tsx?)$/.test(url.pathname)) return null;
    if (url.origin !== window.location.origin) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function retryChunkUrl(url: string, stamp: number): string {
  const next = new URL(url);
  next.searchParams.set("__chunk_retry", String(stamp));
  return next.href;
}

// Come React.lazy, preserva le proprietà del componente, anche se obbligatorie.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        const bustUrl = attempt > 0 ? failedChunkUrl(lastError) : null;
        const mod = bustUrl
          ? ((await import(/* @vite-ignore */ retryChunkUrl(bustUrl, Date.now()))) as {
              default: T;
            })
          : await factory();
        try {
          if (attempt > 0) sessionStorage.removeItem(CHUNK_RELOAD_KEY);
        } catch {
          /* storage non disponibile: ignora */
        }
        return mod;
      } catch (e) {
        lastError = e;
        if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
    throw lastError;
  });
}

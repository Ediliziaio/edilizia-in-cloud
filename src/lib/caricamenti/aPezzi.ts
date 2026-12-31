import { tornaLaRete } from "./rete";

/** Il server accetta solo pezzi da 6 MB esatti (l'ultimo può essere più corto). */
export const PEZZO = 6 * 1024 * 1024;
const TENTATIVI = 5;

/** Il server non ha accettato l'invio a pezzi: chi chiama rifà l'invio normale, che dà anche l'errore giusto. */
export class PezziRifiutati extends Error {
  /** L'ultimo pezzo era partito: se il file risulta «già presente», è il nostro. */
  constructor(messaggio: string, readonly forseArrivato = false) { super(messaggio); }
}

/** Invii rimasti a metà: «Riprova» sullo stesso percorso riparte da dove si era fermato. */
const aMeta = new Map<string, { url: string; file: Blob }>();

interface Invio {
  /** Radice del progetto, senza barra finale. */
  base: string;
  bucket: string;
  percorso: string;
  file: Blob;
  tipo?: string;
  sovrascrivi?: boolean;
  /** Richieste a ogni pezzo: dopo un'attesa lunga il token può essere cambiato. */
  intestazioni: () => Promise<Record<string, string>>;
  progresso?: (percentuale: number) => void;
  inAttesaDiRete?: () => void;
  segnale?: AbortSignal | null;
}

const base64 = (testo: string) => btoa(String.fromCharCode(...new TextEncoder().encode(testo)));
const interrotto = () => new DOMException("Caricamento interrotto", "AbortError");

function richiesta(metodo: string, url: string, intestazioni: Record<string, string>, corpo: Blob | null, segnale?: AbortSignal | null, inviati?: (byte: number) => void) {
  return new Promise<{ stato: number; leggi: (nome: string) => string | null }>((resolve, reject) => {
    if (segnale?.aborted) return reject(interrotto());
    const xhr = new XMLHttpRequest();
    const ferma = () => xhr.abort();
    segnale?.addEventListener("abort", ferma, { once: true });
    xhr.addEventListener("loadend", () => segnale?.removeEventListener("abort", ferma));
    if (inviati) xhr.upload.addEventListener("progress", (e) => inviati(e.loaded));
    xhr.addEventListener("load", () => resolve({ stato: xhr.status, leggi: (nome) => xhr.getResponseHeader(nome) }));
    xhr.addEventListener("error", () => reject(new TypeError("Network error")));
    xhr.addEventListener("timeout", () => reject(new TypeError("Upload timeout")));
    xhr.addEventListener("abort", () => reject(interrotto()));
    xhr.open(metodo, url);
    xhr.timeout = 240_000;
    for (const [nome, valore] of Object.entries({ ...intestazioni, "Tus-Resumable": "1.0.0" })) xhr.setRequestHeader(nome, valore);
    xhr.send(corpo);
  });
}

/**
 * Invio a pezzi (protocollo tus, quello di Supabase Storage): se la rete cade si chiede al server fin dove è arrivato e
 * si riparte da lì. Scritto a mano perché serve una parte sola del protocollo.
 */
export async function caricaAPezzi(p: Invio): Promise<void> {
  const chiave = `${p.bucket}/${p.percorso}`;
  const totale = p.file.size;
  const rimasto = aMeta.get(chiave);
  let url = rimasto?.file === p.file ? rimasto.url : null;
  let fatti = 0;
  let daChiedere = !!url;
  let falliti = 0;
  let ultimoPartito = false;
  const rinuncia = (stato: number) => {
    aMeta.delete(chiave);
    return new PezziRifiutati(`Invio a pezzi rifiutato (${stato})`, ultimoPartito);
  };

  for (;;) {
    try {
      const testata = await p.intestazioni();
      if (!url) {
        const metadati = { bucketName: p.bucket, objectName: p.percorso, contentType: p.tipo || p.file.type || "application/octet-stream", cacheControl: "3600" };
        const r = await richiesta("POST", `${p.base}/storage/v1/upload/resumable`, {
          ...testata, "x-upsert": String(!!p.sovrascrivi), "Upload-Length": String(totale),
          "Upload-Metadata": Object.entries(metadati).map(([k, v]) => `${k} ${base64(v)}`).join(","),
        }, null, p.segnale);
        const codice = r.leggi("Location")?.split("/upload/resumable/")[1];
        if (r.stato >= 500) throw new TypeError(`Network error (${r.stato})`);
        if (r.stato !== 201 || !codice) throw rinuncia(r.stato);
        // Dietro un proxy l'indirizzo può tornare con un altro host o senza prefisso: si usa solo il codice.
        url = `${p.base}/storage/v1/upload/resumable/${codice}`;
        aMeta.set(chiave, { url, file: p.file });
        fatti = 0;
      } else if (daChiedere) {
        const r = await richiesta("HEAD", url, testata, null, p.segnale);
        if (r.stato >= 500) throw new TypeError(`Network error (${r.stato})`);
        const arrivati = Number(r.leggi("Upload-Offset") ?? NaN);
        if (r.stato !== 200 || !Number.isFinite(arrivati)) throw rinuncia(r.stato);
        fatti = arrivati;
      }
      daChiedere = false;
      p.progresso?.(Math.floor((fatti / totale) * 100));

      while (fatti < totale) {
        const da = fatti;
        ultimoPartito = da + PEZZO >= totale;
        const r = await richiesta("PATCH", url, {
          ...(await p.intestazioni()), "x-upsert": String(!!p.sovrascrivi),
          "Content-Type": "application/offset+octet-stream", "Upload-Offset": String(da),
        }, p.file.slice(da, da + PEZZO), p.segnale, (byte) => p.progresso?.(Math.floor((Math.min(da + byte, totale) / totale) * 100)));
        if (r.stato >= 500 || r.stato === 409 || r.stato === 423) throw new TypeError(`Network error (${r.stato})`);
        const arrivati = Number(r.leggi("Upload-Offset") ?? NaN);
        if (r.stato !== 204 || !(arrivati > da)) throw rinuncia(r.stato);
        fatti = arrivati;
        falliti = 0;
      }
      aMeta.delete(chiave);
      return;
    } catch (errore) {
      if (errore instanceof PezziRifiutati) throw errore;
      if (p.segnale?.aborted) {
        // Fermato apposta: «Riprova» riparte da qui, il server butta da solo quello che resta a metà.
        throw interrotto();
      }
      daChiedere = !!url;
      if (++falliti >= TENTATIVI) throw errore;
      if (!navigator.onLine) {
        p.inAttesaDiRete?.();
        if (!(await tornaLaRete(p.segnale))) throw p.segnale?.aborted ? interrotto() : errore;
      } else await new Promise((ok) => setTimeout(ok, 500 * 2 ** (falliti - 1)));
    }
  }
}

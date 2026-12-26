/**
 * Le foto del sopralluogo che aspettano la linea (telefono, 25/12/2026).
 *
 * Prima la foto scattata viveva solo nella memoria della pagina: rete debole più app chiusa voleva dire foto persa.
 * Ora si scrive PRIMA su questo telefono (IndexedDB) e poi si manda, una per volta. Parte da sola quando torna la
 * linea, quando si riapre l'app e ogni mezzo minuto finché ne resta una. Si toglie da qui solo quando il gestionale
 * l'ha registrata, o se la toglie la persona.
 *
 * L'`id` si decide allo scatto ed è anche l'id della riga e il nome del file: rimandare la stessa foto, dopo una
 * risposta persa, non ne crea una seconda.
 */
import { supabase } from "@/integrations/supabase/client";
import { uploadMedia, validateSurveyPhoto } from "@/lib/api/surveys";
import { compressImage } from "@/lib/campo/compressImage";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { SurveyMediaRow } from "@/types/surveys";

export interface PostoFoto {
  surveyId: string;
  areaId?: string | null;
  elementId?: string | null;
  checklistKey?: string | null;
  checklistLabel?: string | null;
  /** Scheda di un elemento: prima dell'invio si ricontrolla che azienda, firma ed elemento siano ancora quelli. */
  companyId?: string | null;
}
export interface FotoInAttesa extends PostoFoto {
  id: string;
  userId: string;
  nome: string;
  tipo: string;
  /** Il contenuto, non il file: su iPhone un Blob salvato può tornare illeggibile. */
  dati: ArrayBuffer;
  creata: number;
  tentativi: number;
  errore?: string;
}
export interface StatoFoto {
  foto: FotoInAttesa[];
  /** Quella che sta partendo adesso. */
  inInvio: string | null;
}

/** C'è qualcosa da mandare: lo legge l'avvio dell'app, senza aprire l'archivio. */
export const SEGNO_FOTO = "sopralluoghi-foto-in-attesa";
const DB = "sopralluoghi-foto", TAVOLA = "foto", OGNI = 30_000;
/** Abbastanza per leggere una targhetta, un decimo del peso di partenza. */
const LATO = 2048, QUALITA = 0.82, LEGGERA = 900 * 1024;

let stato: StatoFoto = { foto: [], inInvio: null };
const ascolti = new Set<() => void>();
const arrivi = new Set<(riga: SurveyMediaRow) => void>();
const dilloATutti = (nuovo: Partial<StatoFoto>) => { stato = { ...stato, ...nuovo }; ascolti.forEach((f) => f()); };
export const statoFoto = () => stato;
export const ascoltaFoto = (f: () => void) => { ascolti.add(f); return () => { ascolti.delete(f); }; };
/** Una foto è arrivata nel gestionale: con la riga vera, da mettere al posto di quella in attesa. */
export const ascoltaArrivi = (f: (riga: SurveyMediaRow) => void) => { arrivi.add(f); return () => { arrivi.delete(f); }; };

function apri(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(TAVOLA, { keyPath: "id" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error("Archivio delle foto occupato da un'altra scheda."));
  });
}
async function conTavola<T>(modo: IDBTransactionMode, cosa: (t: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await apri();
  try {
    return await new Promise<T>((ok, no) => {
      const tr = db.transaction(TAVOLA, modo), r = cosa(tr.objectStore(TAVOLA));
      // «Salvata» solo a transazione chiusa: prima potrebbe ancora tornare indietro (memoria piena).
      tr.oncomplete = () => ok(r.result);
      tr.onerror = tr.onabort = () => no(tr.error ?? r.error ?? new Error("Archivio delle foto non disponibile."));
    });
  } finally { db.close(); }
}
const chiSono = async () => (await supabase.auth.getSession()).data.session?.user.id ?? null;

async function rileggi() {
  const tutte = await conTavola("readonly", (t) => t.getAll() as IDBRequest<FotoInAttesa[]>);
  const io = await chiSono();
  const foto = tutte.filter((f) => f.userId === io).sort((a, b) => a.creata - b.creata);
  try { if (tutte.length) localStorage.setItem(SEGNO_FOTO, "1"); else localStorage.removeItem(SEGNO_FOTO); } catch { /* memoria chiusa */ }
  dilloATutti({ foto });
  return foto;
}

async function alleggerisci(file: File): Promise<File> {
  if (file.size <= LEGGERA) return file;
  const piccola = await compressImage(file, LATO, QUALITA).catch((): null => null);
  return piccola && piccola.size < file.size
    ? new File([piccola], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" })
    : file;
}

/** Mette le foto al sicuro sul telefono e prova a mandarle. Torna gli errori dei file che non sono foto. */
export async function aggiungiFoto(posto: PostoFoto, files: File[]): Promise<string[]> {
  const scarti: string[] = [];
  const userId = await chiSono();
  if (!userId) throw new Error("Accesso scaduto: rientra e riprova.");
  let ultima = Date.now();
  try {
    for (const originale of files) {
      const no = validateSurveyPhoto(originale);
      if (no) { scarti.push(no); continue; }
      const file = await alleggerisci(originale);
      const foto: FotoInAttesa = {
        id: crypto.randomUUID(), userId, nome: file.name, tipo: file.type, dati: await new Response(file).arrayBuffer(),
        creata: ultima++, tentativi: 0,
        surveyId: posto.surveyId, areaId: posto.areaId ?? null, elementId: posto.elementId ?? null,
        checklistKey: posto.checklistKey ?? null, checklistLabel: posto.checklistLabel ?? null, companyId: posto.companyId ?? null,
      };
      await conTavola("readwrite", (t) => t.put(foto));
      await rileggi();
    }
  } finally { avviaFoto(); }
  return scarti;
}

export async function togliFoto(id: string) {
  if (stato.inInvio === id) return;
  await conTavola("readwrite", (t) => t.delete(id));
  await rileggi();
}

let giro: Promise<void> | null = null;
async function manda() {
  for (const { id } of await rileggi()) {
    if (navigator.onLine === false) return;
    const f = stato.foto.find((x) => x.id === id);
    if (!f) continue;
    dilloATutti({ inInvio: id });
    try {
      const riga = await uploadMedia(f.surveyId, new File([f.dati], f.nome, { type: f.tipo }), {
        id: f.id, type: "photo", areaId: f.areaId, elementId: f.elementId, checklistKey: f.checklistKey, checklistLabel: f.checklistLabel,
        ...(f.companyId && { expectedCompanyId: f.companyId }),
      });
      arrivi.forEach((a) => a(riga));
      await conTavola("readwrite", (t) => t.delete(id));
    } catch (e) {
      // Resta qui: una foto non si butta mai perché il gestionale ha detto di no.
      await conTavola("readwrite", (t) => t.put({ ...f, tentativi: f.tentativi + 1, errore: messaggioErrore(e) }));
    } finally { dilloATutti({ inInvio: null }); }
    await rileggi();
  }
}
/** Un giro per volta, anche con due schede aperte. */
export function inviaFoto(): Promise<void> {
  giro ??= (async () => {
    if (navigator.locks) await navigator.locks.request(DB, { ifAvailable: true }, async (mio) => { if (mio) await manda(); else await rileggi(); });
    else await manda();
  })().catch((e) => { console.warn("[sopralluoghi] foto in attesa", e); }).finally(() => { giro = null; });
  return giro;
}

let avviato = false;
/** Da qui in poi le foto partono da sole. Si può chiamare quante volte si vuole. */
export function avviaFoto() {
  if (typeof indexedDB === "undefined") return;
  void inviaFoto();
  if (avviato) return;
  avviato = true;
  const riprova = () => { if (stato.foto.length && document.visibilityState !== "hidden") void inviaFoto(); };
  window.addEventListener("online", riprova);
  document.addEventListener("visibilitychange", riprova);
  setInterval(riprova, OGNI);
}

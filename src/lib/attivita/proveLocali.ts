import { createStore, delMany, get, getMany, keys, setMany } from "idb-keyval";

let archivio: ReturnType<typeof createStore>;
const db = () => (archivio ??= createStore("eic-prove-attivita-v1", "foto"));
export type Prova = {
  id: string;
  ambito: string;
  nome: string;
  tipo: string;
  scadenza: number;
};

// Salva byte e metadati insieme. WebKit in modalità privata può rifiutare i Blob.
function leggi(file: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}
export async function conservaFoto(ambito: string, file: File) {
  const scadenza = Date.now() + 86400000;
  const id = JSON.stringify([scadenza, ambito, crypto.randomUUID()]);
  const prova: Prova = { id, ambito, nome: file.name, tipo: file.type, scadenza };
  const dati = await leggi(file);
  await setMany([[id, prova], ["foto-" + id, dati]], db());
}
export async function proveLocali(ambito: string) {
  const scadute: string[] = [], richieste: string[] = [];
  for (const id of await keys<string>(db())) {
    if (id.startsWith("foto-")) continue;
    const [scadenza, scope] = JSON.parse(id);
    if (scadenza <= Date.now()) scadute.push(id, "foto-" + id);
    else if (ambito === scope) richieste.push(id);
  }
  if (scadute.length) await delMany(scadute, db());
  if (!richieste.length) return [];
  const copie = await getMany<Prova>(richieste, db());
  return copie.filter((p): p is Prova => p?.ambito === ambito && p.scadenza > Date.now());
}
export const rimuoviProva = (id: string) => delMany([id, "foto-" + id], db());

export async function fotoDaInviare(id: string, ambito: string) {
  const prova = await get<Prova>(id, db());
  if (prova?.ambito !== ambito || prova.scadenza <= Date.now()) return null;
  const dati = await get<ArrayBuffer>("foto-" + id, db());
  if (!dati) throw Error("Foto non disponibile");
  return new File([dati], prova.nome, {type: prova.tipo});
}

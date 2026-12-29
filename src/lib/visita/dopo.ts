import { CHIAVE_FINITA, CHIAVE_PULIZIA } from "./visita";

/** Butta le memorie su disco usate dalla visita (in index.html hanno tutte un nome che comincia per «visita-»). */
export async function pulisciDopoVisita(): Promise<void> {
  const elenco = (await indexedDB.databases?.()) ?? [{ name: "visita-keyval-store" }];
  const esiti = await Promise.all(elenco.filter((d) => d.name?.startsWith("visita-")).map((d) => new Promise<boolean>((fatto) => {
    const r = indexedDB.deleteDatabase(d.name!);
    r.onsuccess = () => fatto(true);
    // Bloccata = una visita è ancora aperta in un'altra scheda: si riprova alla prossima apertura.
    r.onblocked = r.onerror = () => fatto(false);
  })));
  if (esiti.every(Boolean)) localStorage.removeItem(CHIAVE_PULIZIA);
}

/** Come è finita la visita appena chiusa: si legge una volta sola. */
export function esitoVisita(): string | null {
  try {
    const motivo = sessionStorage.getItem(CHIAVE_FINITA);
    if (motivo) sessionStorage.removeItem(CHIAVE_FINITA);
    return motivo;
  } catch { return null; }
}

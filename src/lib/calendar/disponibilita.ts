import { campoDayWindow } from "@/lib/campo/timeSummary";

export type AmbitoImpegni = {
  azienda?: string | null;
  utente?: string;
  visibilita: "personale" | "squadra";
  dal: string;
  al: string;
};

export function chiaveImpegni(provider: "google" | "apple" | "outlook", ambito: AmbitoImpegni) {
  return [provider === "google" ? "gcal-busy-slots" : provider + "-busy-slots",
    ambito.azienda, ambito.visibilita, ambito.utente, ambito.dal, ambito.al] as const;
}

export function finestraImpegni({ dal, al }: AmbitoImpegni) {
  return { da: campoDayWindow(dal).start.toISOString(), fino: campoDayWindow(al).end.toISOString() };
}

// Non pubblicare risultati parziali se una pagina successiva fallisce.
export async function leggiPagine<T>(leggi: (da: number, a: number) =>
  PromiseLike<{data: T[] | null; error: unknown}>, signal?: AbortSignal) {
  const righe: T[] = [];
  const limite = 500;
  for (let da = 0; ; da += limite) {
    signal?.throwIfAborted();
    const { data, error } = await leggi(da, da + limite - 1);
    if (error) throw error;
    if (!data) throw new Error("Dati non disponibili");
    righe.push(...data);
    if (data.length < limite) return righe;
  }
}

type Tappa = {
  id: string; assigned_to?: string | null; appointment_date: string;
  appointment_time?: string | null; appointment_end_time?: string | null;
  lat?: number | null; lng?: number | null;
};

export function firmaTappe(tappe: Tappa[]) {
  return tappe.map(a => [a.id, a.assigned_to, a.appointment_date, a.appointment_time,
    a.appointment_end_time, a.lat, a.lng]);
}

export function perPersona<T extends Tappa>(tappe: T[]) {
  const gruppi = new Map<string, T[]>();
  for (const t of tappe) {
    if (!t.assigned_to || !t.appointment_time) continue;
    const gruppo = gruppi.get(t.assigned_to) ?? [];
    gruppo.push(t);
    gruppi.set(t.assigned_to, gruppo);
  }
  return [...gruppi.values()];
}

type Orari = Pick<Tappa, "appointment_date" | "appointment_time" | "appointment_end_time">;
export function ripristinaOrari(prima: Orari, cambi: Partial<Orari>) {
  return {
    appointment_date: prima.appointment_date,
    ...(cambi.appointment_time !== undefined ? { appointment_time: prima.appointment_time } : {}),
    ...(cambi.appointment_end_time !== undefined ? { appointment_end_time: prima.appointment_end_time } : {}),
  };
}

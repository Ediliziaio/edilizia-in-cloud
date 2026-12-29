import { giorniFra, ritardoInserimento, type Arretrato } from "@/lib/orders/centroArretrati";

/** Un arretrato finto: `oggi` serve solo a contare i giorni. */
export function arretrato(id: string, o: Partial<Omit<Arretrato, "importi">> & { importi?: boolean; totale?: number } = {}, oggi = "2026-12-28"): Arretrato {
  const { importi, totale = 100, ...altro } = o;
  const data = altro.data ?? "2026-11-10", inseritoIl = altro.inseritoIl ?? `${data}T15:00:00Z`;
  return {
    id, orderId: "o1", data, mese: data.slice(0, 7), motivo: "mai", inseritoIl, attesaDal: inseritoIl, correttoDa: null, cantiere: "Monza",
    committente: { chiave: "k1", nome: "Alfa" }, responsabile: null, inseritoDa: null, controllatoDa: null, userId: "operaio", persone: [{ chiave: "e:a", nome: "Anna" }], squadre: [], ore: 8,
    giorni: giorniFra(data, oggi), ritardo: ritardoInserimento(data, inseritoIl), attesa: giorniFra(inseritoIl.slice(0, 10), oggi), anomalie: [],
    ...(importi ? { numero: 1, righe: 1, importi: { totale, manodopera: totale, materiali: 0, mezzi: 0, senzaPrezzo: 0 } } : {}), ...altro,
  };
}

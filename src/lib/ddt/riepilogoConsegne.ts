import {formattaQuantitaPerUnita, quantitaPerUnita, type RigaQuantitaDDT} from "./quantitaPerUnita";
import {normalizzaUnitaConfronto} from "./unitaConfronto";
export interface ConsegnaRiepilogo {
  tipo: "ingresso" | "reso" | "servizio";
  destinazione: "cantiere" | "magazzino";
  quantita: number;
  unita_misura: string;
  warehouses?: { name: string } | null;
}
export interface DocumentoQuantitaDDT {
  ricezione_esplicita?: boolean;
  quantita_ricevuta?: number | null;
  destinazione?: string;
  warehouses?: { name: string } | null;
  consegne?: ReadonlyArray<ConsegnaRiepilogo>;
  righe_quantita?: ReadonlyArray<RigaQuantitaDDT>;
}
/** La precisione delle quantità è sei decimali, come nel confronto ordini. */
export function quantitaResiduaDDT(totale: number | null, registrata: number): number {
  const residuo = Number(totale) - registrata;
  return Number.isFinite(residuo) ? Math.max(0, Math.round(residuo * 1e6) / 1e6) : 0;
}
export function riepilogoQuantitaDDT(d: DocumentoQuantitaDDT): string {
  if (!d.ricezione_esplicita && !d.consegne?.length && d.righe_quantita?.length)
    return formattaQuantitaPerUnita(d.righe_quantita);
  if (!d.ricezione_esplicita && !d.consegne?.length)
    return Number(d.quantita_ricevuta ?? 0).toLocaleString("it-IT", {
      maximumFractionDigits: 6,
    });
  const gruppi = new Map<string, { nome: string; um: string; q: number }>();
  // La consegna si salva con l'alias («ml»): si legge come sta scritta sulle righe della bolla («m»).
  const scritte = new Map(quantitaPerUnita(d.righe_quantita ?? []).map((g) => [g.unita, g.scritta]));
  for (const c of d.consegne ?? []) {
    const nome =
      c.tipo === "servizio"
        ? "Servizi"
        : `${c.tipo === "reso" ? "Reso " : ""}${c.destinazione === "cantiere" ? "Cantiere" : "Magazzino"}`;
    const um = normalizzaUnitaConfronto(c.unita_misura);
    const key = `${nome}:${um}`;
    const g = gruppi.get(key) ?? { nome, um, q: 0 };
    g.q += Number(c.quantita);
    gruppi.set(key, g);
  }
  return (
    [...gruppi.values()]
      .map(
        (g) =>
          `${g.nome}: ${g.q.toLocaleString("it-IT", { maximumFractionDigits: 6, useGrouping: true })} ${scritte.get(g.um) || g.um}`,
      )
      .join(" · ") || "Consegne da confermare"
  );
}
export function destinazioneConsegneDDT(d: DocumentoQuantitaDDT): string {
  const destinazioni = new Set(
    d.consegne?.filter((c) => c.tipo !== "servizio").map((c) => c.destinazione),
  );
  if (destinazioni.size > 1) return "Cantiere e magazzino";
  return (destinazioni.values().next().value ?? d.destinazione) === "cantiere"
    ? "In cantiere"
    : "In magazzino";
}
export function magazziniConsegneDDT(d: DocumentoQuantitaDDT): string {
  const nomi = [
    ...new Set(
      d.consegne?.flatMap((c) =>
        c.destinazione === "magazzino" && c.warehouses?.name
          ? [c.warehouses.name]
          : [],
      ) ?? [],
    ),
  ];
  if (nomi.length) return nomi.join(" · ");
  if (destinazioneConsegneDDT(d) === "In cantiere")
    return "Consegna diretta in cantiere";
  return d.warehouses?.name ?? "Magazzino non indicato";
}

/** Un indicatore di presenza, non una somma di unità: righe positive non diventano «zero ricevuto». */
export function haQuantitaRicevutaDDT(d: DocumentoQuantitaDDT): boolean {
  if (d.consegne?.length) {
    const saldi = new Map<string, number>();
    for (const c of d.consegne) {
      if(c.tipo === "servizio" || !Number.isFinite(Number(c.quantita))) continue;
      const um=normalizzaUnitaConfronto(c.unita_misura);
      saldi.set(um,(saldi.get(um)??0)+(c.tipo === "reso"?-1:1)*Number(c.quantita));
    }
    return [...saldi.values()].some(q=>q>0.000001);
  }
  if (d.ricezione_esplicita) return false;
  if (d.righe_quantita?.length) return d.righe_quantita.some(r=>typeof r.quantita === "number" && Number.isFinite(r.quantita) && r.quantita>0);
  return Number.isFinite(Number(d.quantita_ricevuta)) && Number(d.quantita_ricevuta)>0;
}

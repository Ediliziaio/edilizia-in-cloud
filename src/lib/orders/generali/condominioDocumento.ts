// src/lib/orders/generali/condominioDocumento.ts
// I dati del foglio per l'amministratore: lavori comuni e quota di ogni proprietario. Niente su chi ha versato.
import type { Riparto } from "@/lib/orders/generali/condominio";
import type { AziendaDossier } from "@/lib/orders/generali/rendiconto";

export const millesimiIt = (n: number | null) => (n === null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 4 }));

export interface DatiRipartoPdf {
  azienda: AziendaDossier;
  condominio: string;
  amministratore: string | null;
  data: string;
  lavori: { nome: string; tabella: string; imponibile: number; totale: number }[];
  tabelle: string[];
  righe: { nome: string; unita: string | null; millesimi: (number | null)[]; quota: number }[];
  totaliMillesimi: number[];
  totale: number;
  /** Quello che l'amministratore deve sapere prima di usare le quote. */
  avvisi: string[];
}

export function datiRipartoPdf({ riparto, tabelle, totaliMillesimi, nomi, ...resto }: {
  azienda: AziendaDossier; condominio: string; amministratore: string | null; data: string;
  riparto: Riparto; tabelle: string[]; totaliMillesimi: number[]; nomi: Map<string, string>;
}): DatiRipartoPdf {
  return {
    ...resto, tabelle, totaliMillesimi,
    lavori: riparto.divisi.map(({ lavoro, tabella }) => ({ nome: nomi.get(lavoro.id) ?? "—", tabella: tabella.nome, imponibile: lavoro.imponibile, totale: lavoro.conIva })),
    righe: riparto.righe.map((r) => ({ nome: r.proprieta.nome, unita: r.proprieta.unita, millesimi: r.millesimi, quota: r.quota })),
    totale: riparto.totale,
    avvisi: [
      ...tabelle.flatMap((nome, i) => (totaliMillesimi[i] === 1000 || !riparto.divisi.some((x) => x.tabella.nome === nome) ? []
        : [`La tabella «${nome}» fa ${millesimiIt(totaliMillesimi[i])} millesimi e non 1.000: le quote sono calcolate in proporzione.`])),
      ...riparto.nonDivisi.map((l) => `Non ancora diviso: ${nomi.get(l.id) ?? "—"}, ${l.conIva.toLocaleString("it-IT", { style: "currency", currency: "EUR" })} con IVA.`),
    ],
  };
}

export const nomeFileRiparto = (condominio: string) =>
  `Divisione spesa - ${condominio.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)}.pdf`;

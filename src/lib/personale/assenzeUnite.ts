/**
 * Elenco unico delle assenze di una persona: quelle registrate nella scheda
 * (hr_assenze_eventi) e le richieste di assenza fatte dalle Richieste.
 * Solo funzioni pure: niente letture, niente testi.
 */
import type { HrAssenza } from "@/types/hrDocumenti";
import type { HrRichiesta, RichiestaTipo } from "@/types/hr";

/** Le richieste che sono un'assenza. Straordinari, trasferte, rimborsi ecc. restano fuori. */
export const TIPI_RICHIESTA_ASSENZA = [
  "ferie", "permesso", "rol", "malattia", "infortunio", "maternita", "paternita", "lutto",
  "legge_104", "sciopero", "congedo_studio",
] as const satisfies readonly RichiestaTipo[];

export type TipoRichiestaAssenza = (typeof TIPI_RICHIESTA_ASSENZA)[number];

export type RichiestaAssenza = Pick<
  HrRichiesta, "id" | "tipo" | "stato" | "data_inizio" | "data_fine" | "ore_richieste"
>;

export type VoceAssenza =
  | { origine: "evento"; chiave: string; evento: HrAssenza }
  | { origine: "richiesta"; chiave: string; richiesta: RichiestaAssenza };

const periodo = (v: VoceAssenza) => (v.origine === "evento" ? v.evento : v.richiesta);

/** Unisce le due letture, le più recenti prima (per data di inizio, poi di fine). */
export function unisciAssenze(eventi: readonly HrAssenza[], richieste: readonly RichiestaAssenza[]): VoceAssenza[] {
  const tipi: readonly string[] = TIPI_RICHIESTA_ASSENZA;
  const voci: VoceAssenza[] = [
    ...eventi.map((evento): VoceAssenza => ({ origine: "evento", chiave: `evento-${evento.id}`, evento })),
    ...richieste
      .filter((r) => tipi.includes(r.tipo))
      .map((richiesta): VoceAssenza => ({ origine: "richiesta", chiave: `richiesta-${richiesta.id}`, richiesta })),
  ];
  return voci.sort((a, b) => {
    const x = periodo(a);
    const y = periodo(b);
    return y.data_inizio.localeCompare(x.data_inizio)
      || (y.data_fine ?? y.data_inizio).localeCompare(x.data_fine ?? x.data_inizio)
      || a.chiave.localeCompare(b.chiave);
  });
}

/** Giorni di calendario dal–al, estremi compresi. Null se il periodo non è completo. */
export function giorniDelPeriodo(dal?: string | null, al?: string | null): number | null {
  if (!dal || !al) return null;
  // Arrotondato: nelle settimane del cambio d'ora un giorno non dura 24 ore.
  const giorni = Math.round((new Date(`${al}T00:00:00`).getTime() - new Date(`${dal}T00:00:00`).getTime()) / 864e5) + 1;
  return giorni > 0 ? giorni : null;
}

/** Un valore diverso dal conto sulle date l'ha messo una persona (es. mezza giornata). */
export function giorniScrittiAMano(a: { giorni?: number | null; data_inizio?: string | null; data_fine?: string | null }): boolean {
  return a.giorni != null && Number(a.giorni) !== giorniDelPeriodo(a.data_inizio, a.data_fine);
}

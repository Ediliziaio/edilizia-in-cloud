export * from "@/lib/preventivi/calcoliComputo";

const n = (x: unknown) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

/**
 * Superfici per il computo del bagno:
 *  - pavimento = superficie del bagno (mq)
 *  - rivestimento pareti = perimetro × altezza di rivestimento (mq, lordo aperture)
 * Valori arrotondati a 0,1 mq, da usare nelle voci pavimento/rivestimento del computo.
 */
export function calcRivestimenti(
  pavimentoMq: number,
  perimetroMl: number,
  hRivestimento: number,
): { pavimento_mq: number; rivestimento_mq: number } {
  const pav = Math.max(0, n(pavimentoMq));
  const per = Math.max(0, n(perimetroMl));
  const h = Math.max(0, n(hRivestimento));
  return {
    pavimento_mq: Math.round(pav * 10) / 10,
    rivestimento_mq: Math.round(per * h * 10) / 10,
  };
}

const due = (v: number) => Math.round(v * 100) / 100;

/** L'altezza del rivestimento quando non è scritta. */
export const ALTEZZA_RIVESTIMENTO_DI_SERIE_M = 2.1;

export interface RivestimentoBagno { lordoMq: number; detrazioniMq: number; nettoMq: number }

/**
 * Metri quadri di rivestimento: perimetro × altezza del rivestimento, meno la parte di porte
 * e finestre che cade sotto quell'altezza. Una finestra col davanzale sopra il rivestimento
 * non toglie niente; una porta toglie la sua larghezza fino all'altezza del rivestimento.
 * Una zona più alta della fascia (la doccia) aggiunge solo la parte che sta sopra: sono gli stessi m² delle schede.
 */
export function mqRivestimento(perimetroMl: number, altezzaRivestimentoM: number, aperture: ReadonlyArray<Pick<import("./catenaSopralluogo").AperturaBagno, "larghezzaCm" | "altezzaCm" | "davanzaleCm">> = [], zone: ReadonlyArray<import("./catenaSopralluogo").ZonaRivestitaBagno> = []): RivestimentoBagno {
  const perimetro = Number.isFinite(perimetroMl) ? Math.max(0, perimetroMl) : 0;
  const h = Number.isFinite(altezzaRivestimentoM) ? Math.max(0, altezzaRivestimentoM) : 0;
  // Di ogni zona conta la fascia sopra h; un vano che ci cade dentro toglie anche lì.
  const sopra = zone.map((z) => {
    const da = Math.max(h, z.daCm / 100), a = z.aCm / 100;
    return { mq: Math.max(0, a - da) * z.larghezzaCm / 100, vani: z.vani.reduce((t, v) => t + Math.max(0, Math.min(a, v.aCm / 100) - Math.max(da, v.daCm / 100)) * v.larghezzaCm / 100, 0) };
  });
  const lordo = perimetro * h + sopra.reduce((t, z) => t + z.mq, 0);
  const detrazioni = aperture.reduce((tot, a) => {
    const basso = Math.max(0, a.davanzaleCm) / 100;
    const alto = Math.min(h, (Math.max(0, a.davanzaleCm) + Math.max(0, a.altezzaCm)) / 100);
    return tot + Math.max(0, alto - basso) * Math.max(0, a.larghezzaCm) / 100;
  }, 0) + sopra.reduce((t, z) => t + z.vani, 0);
  const tolte = Math.min(lordo, detrazioni);
  return { lordoMq: due(lordo), detrazioniMq: due(tolte), nettoMq: due(lordo - tolte) };
}

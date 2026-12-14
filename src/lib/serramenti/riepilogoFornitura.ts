import { SERRAMENTI_TEMPLATE_MODULES } from "@/lib/moduli-vendita/serramentiTemplateModules";

const poseStandard = new Set<string>(
  SERRAMENTI_TEMPLATE_MODULES.flatMap((m) =>
    m.works.filter((v) => /^(Posa|Installazione) /.test(v)),
  ),
);

export function riepilogoFornitura(
  righe: readonly { quantita?: number | null; posa_esclusa?: boolean | null }[],
) {
  let totale = 0,
    esclusi = 0;
  for (const r of righe) {
    const n = r.quantita ?? 1;
    totale += n;
    if (r.posa_esclusa) esclusi += n;
  }
  const tutti = totale > 0 && esclusi === totale;
  const nota = !esclusi
    ? ""
    : tutti
      ? "Posa esclusa per tutta la fornitura."
      : `Posa esclusa per ${esclusi} ${esclusi === 1 ? "pezzo" : "pezzi"} su ${totale} (solo fornitura).`;
  // Limita la correzione alle diciture predefinite, preservando il testo libero.
  const applicabile = (voce: string | { titolo: string }) =>
    !(tutti && typeof voce === "string" && poseStandard.has(voce));
  return { nota, applicabile };
}

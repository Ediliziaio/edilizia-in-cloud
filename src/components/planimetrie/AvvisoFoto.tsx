import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { controllaFoto, type DifettoFoto } from "@/lib/planimetrie/qualitaFoto";
import type { RitaglioPianta } from "@/lib/planimetrie/documentoImmagine";

/** Prima di spendere il credito: cosa può andare storto nella lettura e come rimediare. Non blocca niente. */
export function AvvisoFoto({ file, ritaglio }: { file: File; ritaglio: RitaglioPianta | null }) {
  const t = useT();
  const [esito, setEsito] = useState<{ file: File; ritaglio: RitaglioPianta | null; difetti: DifettoFoto[] } | null>(null);
  useEffect(() => {
    let vivo = true;
    void controllaFoto(file, ritaglio).then((difetti) => { if (vivo) setEsito({ file, ritaglio, difetti }); });
    return () => { vivo = false; };
  }, [file, ritaglio]);
  const difetti = esito?.file === file && esito.ritaglio === ritaglio ? esito.difetti : [];
  if (!difetti.length) return null;
  const frasi: Record<DifettoFoto, string> = {
    piccola: t("È piccola: usa la foto originale, non quella ricevuta su WhatsApp."),
    sfocata: t("È sfocata: rifalla tenendo fermo il telefono."),
    buia: t("È buia: rifalla con più luce."),
    storta: t("È storta: rifalla dall’alto, con i bordi del foglio dritti."),
  };
  return <div role="status" className="flex gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs leading-relaxed text-orange-900">
    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div>
      <p className="font-semibold">{t("Con questa foto l’AI può sbagliare le misure")}</p>
      <ul>{difetti.map((d) => <li key={d}>{frasi[d]}</li>)}</ul>
    </div>
  </div>;
}

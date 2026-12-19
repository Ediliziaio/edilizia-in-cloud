import type { DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { vistePdfTetto } from "../../../../supabase/functions/_shared/fvVistePdf";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FvVistePdfTetto({ piano, modificabile, onChange }: { piano: DisegnoCommercialeFv; modificabile: boolean; onChange: (p: DisegnoCommercialeFv) => void }) {
  const t = useT();
  const viste = vistePdfTetto(piano);
  const aiuto = t("Il PDF include solo le viste selezionate e disponibili. Attiva il 3D dopo aver verificato la ricostruzione e l’altezza del tetto.");
  return <fieldset className="min-w-0 px-3 py-1.5" title={aiuto}>
    <legend className="sr-only">{t("Viste del tetto nel PDF")}</legend>
    <div className="flex flex-wrap items-center gap-x-3 text-xs">
      <strong className="text-slate-600">PDF</strong>
      {([...(piano.mappa ? [["satellite", "Satellite con pannelli"]] : []), ["pianta", "Disegno 2D"], ...(piano.mappa ? [["treD", "Vista 3D"]] : [])] as Array<[keyof typeof viste, string]>).map(([id, label]) => <label key={id} className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 text-slate-700"><input type="checkbox" className="accent-emerald-700" checked={viste[id]} disabled={!modificabile} onChange={e => onChange({ ...piano, vistePdf: { ...viste, [id]: e.target.checked } })}/>{t(label)}</label>)}
    </div>
    <p className="sr-only">{aiuto}</p>
  </fieldset>;
}

import { ScanLine } from "lucide-react";
import type { Planimetria } from "@/components/planimetrie/editor/adattatore";
import { useBlobRef } from "./useBlobRef";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function EsitoLetturaPianta({ pianta, sorgente, avvisi = [] }: { pianta: Planimetria; sorgente?: { file: Blob; nome: string }; avvisi?: string[] }) {
  const t = useT();
  const immagine = useBlobRef<HTMLImageElement>(sorgente?.file, "src");
  const link = useBlobRef<HTMLAnchorElement>(sorgente?.file, "href");
  const locali = pianta.livelli.flatMap((l) => l.fatto.locali);
  const aperture = pianta.livelli.flatMap((l) => l.fatto.aperture);
  const elementi = pianta.livelli.flatMap((l) => l.fatto.elementi);
  const daChiarire = pianta.letturaDocumento?.verifiche?.filter((v) => v.sigla && !v.conferma).length ?? 0;
  return <section aria-label={t("Risultato della lettura del documento")} className="rounded-xl border bg-background p-3">
    <details>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="flex items-center gap-2 font-semibold"><ScanLine className="h-4 w-4 text-primary" />{t("Bozza ricavata dal documento")}</span><span className="text-xs font-medium text-primary">{t("Confronta con il foglio ↕")}</span></summary>
    <div className="mt-3 flex flex-wrap items-start gap-4">
      {sorgente && <a ref={link} target="_blank" rel="noreferrer" aria-label={t("Apri il documento letto dall’AI")} className="shrink-0 rounded-lg border bg-muted/30 p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><img ref={immagine} alt={t("Documento usato per la lettura AI")} className="h-32 w-32 object-contain" /></a>}
      <div className="min-w-[200px] flex-1">
        <p className="text-sm text-muted-foreground">{t("Confronta il disegno con il foglio originale prima di salvarlo.")}</p>
        <p className="mt-3 text-xs text-muted-foreground">{t("Le misure con ≈ restano stimate. Controlla soprattutto i numeri scritti a mano, i rientri e le aperture.")}</p>
      </div>
    </div>
    </details>
    <div className="mt-2 flex flex-wrap gap-2 text-xs">{[`${locali.length} ${locali.length === 1 ? "ambiente" : "ambienti"}`, `${aperture.filter((a) => a.tipo === "porta" || a.tipo === "varco").length} porte / passaggi`, `${aperture.filter((a) => a.tipo === "finestra" || a.tipo === "portafinestra").length} finestre / portefinestre`, `${elementi.length} arredi / sanitari`, ...(daChiarire ? [daChiarire === 1 ? t("1 riquadro da chiarire") : t("{n} riquadri da chiarire", { n: daChiarire })] : [])].map((s) => <span key={s} className="rounded-md bg-muted px-2 py-1">{s}</span>)}</div>
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer">Controlla il riconoscimento piano per piano</summary>
      {pianta.livelli.map(p=>{
        const {muri,locali,aperture}=p.fatto;
        const stime=[...muri,...locali,...aperture].filter(o=>o.origine==="stimata"||Object.values(o.origineMisure??{}).includes("stimata")).length;
        return <p className="mt-2" key={p.id}>{p.nome} · {muri.length} muri · {locali.length} locali · {aperture.length} aperture · {stime} elementi con stime
          {(!muri.length||!locali.length||!aperture.length)&&" · Confronta gli elementi mancanti con il documento"}</p>;
      })}
    </details>
    {avvisi.length > 0 && <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-950">
      <p className="font-semibold">{t("Da verificare sul documento")}</p>
      <p className="mt-1">{avvisi[0]}</p>
      {avvisi.length > 1 && <details className="mt-2"><summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("Altre {n} osservazioni della lettura", { n: avvisi.length - 1 })}</summary><ul className="mt-2 list-disc space-y-1.5 pl-4">{avvisi.slice(1).map((a, i) => <li key={`${i}:${a}`}>{a}</li>)}</ul></details>}
    </div>}
    {sorgente && (!aperture.length || (!elementi.length && !daChiarire)) && <p className="mt-2 rounded-lg bg-orange-50 px-3 py-2 text-xs text-orange-900">{!aperture.length ? `${t("Porte e finestre non riconosciute.")} ` : ""}{!elementi.length && !daChiarire ? `${t("Arredi e sanitari non riconosciuti.")} ` : ""}{t("Questo non significa che siano assenti: confronta i simboli sul foglio.")}</p>}
  </section>;
}

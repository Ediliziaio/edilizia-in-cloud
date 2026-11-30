import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { analizzaFotoDocumento } from "@/lib/files/qualitaDocumento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function QualitaDocumento({files, primaInvio = false}: {files: ReadonlyArray<File>; primaInvio?: boolean}) {
  const t = useT(), [ripeti, setRipeti] = useState(0);
  const [correnti, setCorrenti] = useState(files);
  // I genitori possono creare [file] a ogni render: contano i file, non il nuovo array.
  if (correnti.length !== files.length || files.some((file, i) => file !== correnti[i])) setCorrenti(files);
  const [esito, setEsito] = useState<{files: ReadonlyArray<File>; avvisi: string[]; letti: number} | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const avvisi: string[] = []; let letti = 0;
      // Sequenziale: decodificare tante fotografie ad alta risoluzione insieme consuma memoria.
      for (const file of correnti) {
        try {
          const q = await analizzaFotoDocumento(file, controller.signal, ripeti > 0);
          if (q) { letti++; avvisi.push(...q.avvisi.map(a => `${file.name}: ${t(a)}`)); }
        } catch { if (!controller.signal.aborted) avvisi.push(`${file.name}: ${t("Controllo automatico della foto non disponibile. Verifica l'originale ingrandito.")}`); }
        if (controller.signal.aborted) return;
      }
      setEsito({files: correnti, avvisi, letti});
    })();
    return () => controller.abort();
  }, [correnti, ripeti, t]);
  if (!esito || esito.files !== correnti || (!esito.letti && !esito.avvisi.length)) return null;
  return <section aria-label={t("Qualità delle foto")} className="space-y-1 border-t bg-background p-2 text-xs">
    {esito.avvisi.length ? <><p className="font-medium text-amber-800 dark:text-amber-300">{primaInvio ? t("Controlla le foto prima di inviarle") : t("Controlla le foto prima di confermare i dati")}</p><ul className="list-disc space-y-1 pl-4">{esito.avvisi.map((a,i) => <li key={i}>{a}</li>)}</ul></> : <p className="text-muted-foreground">{t("Dimensioni e contrasto controllati. Verifica comunque testo e quantità sull'originale.")}</p>}
    <Button type="button" size="sm" variant="ghost" className="h-7 px-1 text-xs" onClick={() => { setEsito(null); setRipeti(n => n + 1); }}>{t("Ricontrolla le foto")}</Button>
  </section>;
}

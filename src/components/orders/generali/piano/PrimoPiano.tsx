// src/components/orders/generali/piano/PrimoPiano.tsx
// Quando il piano non c'è: il prossimo passo, non una tabella di zeri (piano §3.1 punto 4).
// Si parte dalle voci tipiche del modello, da zero o da un foglio Excel.
import { ClipboardPaste, FilePlus2, FileSpreadsheet, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { euro, nomeMese, nomePiano } from "@/components/orders/generali/piano/formato";
import { messaggioPiano, useNuovaVersionePiano } from "@/hooks/useGeneralePiano";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { CATEGORIE_PIANO, vociDiPartenzaDalleDate } from "@/lib/orders/generali/pianoCategorie";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PrimoPiano({ riepilogo, puoModificare, mese, onCreato, onImportaFile }: {
  riepilogo: RiepilogoGenerale;
  puoModificare: boolean;
  /** Il mese da cui partono le voci (questo mese), se la commessa non ha date. */
  mese: string;
  onCreato: (versioneId: string, incolla: boolean) => void;
  onImportaFile: () => void;
}) {
  const t = useT();
  const g = riepilogo.generale;
  const crea = useNuovaVersionePiano(g.id);
  // Le date e il prezzo d'acquisto scritti alla nascita della commessa mettono le voci sui mesi giusti.
  const vedeImporti = riepilogo.permessi.importi;
  const { data_rogito: rogito, prezzo } = g.dati?.immobile ?? {};
  const voci = vociDiPartenzaDalleDate(g.modello, vedeImporti ? g.valore : null, {
    inizio: g.inizio, rogito: typeof rogito === "string" ? rogito : null, prezzo: vedeImporti && typeof prezzo === "number" ? prezzo : null,
  }, mese);

  const parti = (conVoci: boolean, incolla = false) =>
    crea.mutate(conVoci ? voci : [], {
      onSuccess: (id) => {
        if (!incolla) toast.success(conVoci ? t("Piano creato: scrivi gli importi e correggi i mesi") : t("Piano creato"));
        onCreato(id, incolla);
      },
      onError: (e) => toast.error(messaggioPiano(e, "il piano")),
    });

  return (
    <section aria-labelledby="primo-piano-titolo" className="rounded-lg border bg-card px-4 py-5 sm:px-6">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("Prossimo passo")}</p>
      <h2 id="primo-piano-titolo" className="mt-1 text-lg font-semibold">{t("Scrivi {piano}", { piano: nomePiano(g.modello) })}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        {t("Ricavi e costi previsti, ognuno con il mese in cui il denaro entra o esce. Da lì l'app confronta il previsto con quello che registri sulle commesse e ti dice margine a finire, flusso di cassa e capitale impegnato.")}
      </p>

      <div className="mt-4 rounded-md border bg-muted/20">
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">{t("Le voci tipiche da cui partire (importi da scrivere, mesi da correggere):")}</p>
        <ul className="divide-y text-sm">
          {voci.map((v) => (
            <li key={`${v.categoria}-${v.descrizione}`} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0 truncate">
                {v.descrizione}
                <span className="ml-1.5 text-xs text-muted-foreground">{v.tipo === "ricavo" ? t("ricavo") : CATEGORIE_PIANO[v.categoria].nome.toLowerCase()}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {v.importo > 0 ? `${euro(v.importo)} · ` : ""}{nomeMese(v.mese)}{v.durataMesi > 1 ? ` ${t("per {n} mesi", { n: v.durataMesi })}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {puoModificare ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={onImportaFile} disabled={crea.isPending}>
            <FileSpreadsheet className="mr-1.5 h-4 w-4" /> {t("Importa business plan")}
          </Button>
          <Button onClick={() => parti(true)} disabled={crea.isPending}>
            {crea.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
            {t("Parti con queste voci")}
          </Button>
          <Button variant="outline" onClick={() => parti(false, true)} disabled={crea.isPending}>
            <ClipboardPaste className="mr-1.5 h-4 w-4" /> {t("Incolla da Excel")}
          </Button>
          <Button variant="ghost" onClick={() => parti(false)} disabled={crea.isPending}>
            <FilePlus2 className="mr-1.5 h-4 w-4" /> {t("Parti da zero")}
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{t("Il piano lo scrive chi può modificare le commesse, da tablet o computer.")}</p>
      )}
    </section>
  );
}

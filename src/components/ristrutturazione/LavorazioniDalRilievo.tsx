/** Nel computo: le lavorazioni scritte nel sopralluogo, stanza per stanza. Si scelgono, entrano senza prezzo. */
import { useMemo, useState } from "react";
import { ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pickedToComputoVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { lavorazioniDaProporre, type LavorazioneRilevata } from "@/lib/ristrutturazione/catenaSopralluogo";
import { lavorazioniViste, segnaLavorazioniViste } from "@/lib/ristrutturazione/collegamentoSopralluogo";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RstComputoVoce } from "@/types/ristrutturazione";

const UNITA: Record<string, string> = { mq: "m²", ml: "m" };

export function LavorazioniDalRilievo({ lavorazioni, codice, voci, progettoId, companyId, onCambia }: {
  lavorazioni: LavorazioneRilevata[]; codice: string | null; voci: RstComputoVoce[]; progettoId: string; companyId: string;
  onCambia: (voci: RstComputoVoce[]) => void;
}) {
  const t = useT();
  const [viste, setViste] = useState(() => lavorazioniViste(progettoId));
  const [aperto, setAperto] = useState(false);
  const [escluse, setEscluse] = useState<ReadonlySet<string>>(() => new Set());
  const proposte = useMemo(() => lavorazioniDaProporre(lavorazioni, voci, viste), [lavorazioni, voci, viste]);
  if (!proposte.length) return null;
  const scelte = proposte.filter((p) => !escluse.has(p.id));
  const stanze = [...new Set(proposte.map((p) => p.ambiente))];
  const chiudi = () => setViste(segnaLavorazioniViste(progettoId, proposte.map((p) => p.id)));

  const aggiungi = () => {
    const nuove = scelte.map((l, i): RstComputoVoce => ({
      ...pickedToComputoVoce(
        { descrizione: l.descrizione, unita_misura: l.unita_misura, prezzo_unitario: 0, costo_materiali: 0, costo_manodopera: 0, quantita: l.quantita ?? undefined },
        { progetto_id: progettoId, company_id: companyId, capitolo_nome: l.capitolo_nome, ordine: voci.length + i },
      ),
      quantita: l.quantita,
      ambiente: l.ambiente,
    }));
    onCambia([...voci, ...nuove]);
    chiudi();
    setAperto(false);
    toast.success(t("{n} lavorazioni aggiunte dal sopralluogo: restano da mettere i prezzi.", { n: nuove.length }));
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950">
        <ClipboardList className="h-4 w-4 shrink-0 text-emerald-700" />
        <span className="min-w-0 flex-1 basis-48">{t("Lavorazioni scritte nel sopralluogo {codice}: {n}", { codice: codice ?? "", n: proposte.length })}</span>
        <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={chiudi}>{t("Non aggiungere")}</Button>
        <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-2.5 text-xs" onClick={() => { setEscluse(new Set()); setAperto(true); }}>{t("Rivedi")}</Button>
      </div>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Lavorazioni dal sopralluogo")}</DialogTitle>
            <DialogDescription>{t("Togli la spunta a quelle che non servono. I prezzi si mettono dopo, nel computo.")}</DialogDescription>
          </DialogHeader>
          {stanze.map((stanza) => (
            <section key={stanza} aria-label={stanza}>
              <h3 className="mb-1 text-xs font-semibold text-slate-700">{stanza}</h3>
              <ul className="divide-y rounded-lg border">
                {proposte.filter((p) => p.ambiente === stanza).map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/50">
                      <Checkbox className="mt-0.5" checked={!escluse.has(p.id)} onCheckedChange={(si) => setEscluse((prima) => { const dopo = new Set(prima); if (si) dopo.delete(p.id); else dopo.add(p.id); return dopo; })} />
                      <span className="min-w-0 flex-1 text-sm">{p.descrizione}<span className="block text-[11px] text-muted-foreground">{p.capitolo_nome}</span></span>
                      <span className={`shrink-0 text-sm tabular-nums ${p.quantita === null ? "text-orange-700" : ""}`}>
                        {p.quantita === null ? t("da misurare") : `${p.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} ${UNITA[p.unita_misura] ?? p.unita_misura}`}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button type="button" disabled={!scelte.length} onClick={aggiungi}>{t("Aggiungi al computo")} ({scelte.length})</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

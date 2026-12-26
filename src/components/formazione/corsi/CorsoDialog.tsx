import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { StatoSalvataggio } from "@/hooks/useCorsiAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AREE, PER_CHI, cosaManca, pubblicato, type Corso, type Mancanza } from "@/lib/formazione/corsi";
import { ContenutiCorso } from "./ContenutiCorso";
import { PersoneCorso } from "./PersoneCorso";
import { SceltaArea, SceltaPerChi } from "./Scelte";

export type SchedaCorso = "contenuti" | "persone" | "impostazioni";

function Passo({ n, fatto }: { n: number; fatto: boolean }) {
  return fatto ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
    : <span aria-hidden="true" className="flex h-4 w-4 items-center justify-center rounded-full border text-[10px] font-semibold leading-none">{n}</span>;
}

/** Tutto quello che riguarda un corso, in una finestra. Le modifiche si salvano da sole. */
export function CorsoDialog({ companyId, userId, corso, scheda, stato, assegnati = 0, onCambia, onRiprova, onDuplica, onClose }: {
  companyId: string;
  userId: string | null;
  corso: Corso;
  scheda: SchedaCorso;
  stato: StatoSalvataggio;
  /** Quante persone ce l'hanno: serve solo alla spunta del terzo passo. */
  assegnati?: number;
  onCambia: (cambia: (corso: Corso) => Corso) => void;
  onRiprova: () => void;
  onDuplica: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<SchedaCorso>(scheda);
  const [duplico, setDuplico] = useState(false);
  const bloccato = corso.sourceType === "platform";
  const visibile = pubblicato(corso);
  const manca = cosaManca(corso);

  const dice = (m: Mancanza): string => {
    if (m.cosa === "titolo") return t("scrivi il titolo");
    if (m.cosa === "contenuti") return t("aggiungi almeno un contenuto");
    if (m.cosa === "non_si_aprono") return m.quanti === 1 ? t("sistema 1 contenuto che non si apre") : t("sistema {n} contenuti che non si aprono", { n: m.quanti });
    return m.quanti === 1 ? t("completa 1 punto nei testi") : t("completa {n} punti nei testi", { n: m.quanti });
  };
  const elenco = manca.map(dice).join(", ");

  const pubblica = () => {
    onCambia((c) => ({ ...c, status: visibile ? "bozza" : "pubblicato" }));
    toast.success(visibile ? t("Corso di nuovo in bozza: non lo vede più nessuno") : t("Corso pubblicato"));
    // Il passo dopo la pubblicazione è scegliere chi lo deve fare.
    if (!visibile) setTab("persone");
  };
  const duplica = async () => {
    setDuplico(true);
    try { await onDuplica(); } finally { setDuplico(false); }
  };

  return <Dialog open onOpenChange={(aperto) => { if (!aperto) onClose(); }}>
    {/* Il fuoco resta sulla finestra: finiva sul primo titolo, già selezionato, e un tasto premuto per sbaglio lo cancellava. */}
    <DialogContent onOpenAutoFocus={(e) => { e.preventDefault(); (e.target as HTMLElement | null)?.focus({ preventScroll: true }); }} className="top-1/2 flex h-[min(88dvh,46rem)] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl p-0 focus:outline-none">
      <DialogHeader className="shrink-0 px-6 pb-3 pr-12 pt-5 text-left">
        <DialogTitle className="truncate leading-tight">{corso.title.trim() || t("Corso senza titolo")}</DialogTitle>
        <DialogDescription>{[t(AREE[corso.area]), t("Per: {chi}", { chi: t(PER_CHI[corso.audience]) }), visibile ? t("Pubblicato") : t("Bozza")].join(" · ")}</DialogDescription>
      </DialogHeader>
      <Tabs value={tab} onValueChange={(v) => setTab(v as SchedaCorso)} className="flex min-h-0 flex-1 flex-col">
        {/* I passi, in ordine: cosa c'è dentro, per chi è, chi lo deve fare. La spunta dice quali sono a posto. */}
        <TabsList className="mx-6 w-fit shrink-0">
          <TabsTrigger value="contenuti" className="gap-1.5">{!bloccato && <Passo n={1} fatto={!manca.some((m) => m.cosa !== "titolo")} />}{t("Contenuti")}</TabsTrigger>
          <TabsTrigger value="impostazioni" className="gap-1.5">{!bloccato && <Passo n={2} fatto={!manca.some((m) => m.cosa === "titolo")} />}{t("Impostazioni")}</TabsTrigger>
          <TabsTrigger value="persone" className="gap-1.5">{!bloccato && <Passo n={3} fatto={visibile && assegnati > 0} />}{t("Persone")}</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TabsContent value="contenuti" className="mt-0"><ContenutiCorso companyId={companyId} corso={corso} bloccato={bloccato} onCambia={onCambia} /></TabsContent>
          <TabsContent value="persone" className="mt-0"><PersoneCorso companyId={companyId} userId={userId} corso={corso} /></TabsContent>
          <TabsContent value="impostazioni" className="mt-0 grid gap-4">
            <div className="grid gap-1.5"><Label htmlFor="corso-titolo">{t("Titolo")}</Label>
              <Input id="corso-titolo" value={corso.title} maxLength={180} disabled={bloccato} onChange={(e) => { const title = e.target.value; onCambia((c) => ({ ...c, title })); }} /></div>
            <div className="grid gap-1.5"><Label htmlFor="corso-descrizione">{t("Descrizione")}</Label>
              <Textarea id="corso-descrizione" rows={3} value={corso.description} disabled={bloccato} onChange={(e) => { const description = e.target.value; onCambia((c) => ({ ...c, description })); }} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <SceltaArea value={corso.area} disabled={bloccato} onChange={(area) => onCambia((c) => ({ ...c, area }))} />
              <SceltaPerChi value={corso.audience} disabled={bloccato} onChange={(audience) => onCambia((c) => ({ ...c, audience }))} />
            </div>
            <p className="text-xs text-muted-foreground">{t("Da pubblicato lo vede il gruppo scelto, più le persone a cui lo assegni.")}</p>
          </TabsContent>
        </div>
      </Tabs>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t px-6 py-3">
        <div className="mr-auto min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
          {bloccato ? t("Corso di Edilizia in Cloud: puoi assegnarlo, oppure duplicarlo per cambiarlo.") : <>
            {stato === "errore" ? <span className="text-destructive">{t("Non salvato.")} <button type="button" className="font-medium underline" onClick={onRiprova}>{t("Riprova")}</button></span> : stato === "salvo" ? t("Salvo…") : t("Salvato")}
            {elenco && <span> · {visibile ? t("Da sistemare: {cosa}.", { cosa: elenco }) : t("Per pubblicarlo: {cosa}.", { cosa: elenco })}</span>}
          </>}
        </div>
        {bloccato ? <Button type="button" disabled={duplico} onClick={() => void duplica()}>{duplico && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Duplica")}</Button>
          : visibile ? <Button type="button" variant="outline" onClick={pubblica}>{t("Rimetti in bozza")}</Button>
          : <Button type="button" disabled={manca.length > 0} onClick={pubblica}>{t("Pubblica")}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}

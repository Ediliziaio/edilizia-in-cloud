import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { corsoNuovo, type Corso } from "@/lib/formazione/corsi";
import { MODELLI_CORSO } from "@/lib/formazione/modelliCorso";
import type { PortalArea, PortalAudience } from "@/lib/portalLearningApi";
import { cn } from "@/lib/utils";
import { SceltaArea, SceltaPerChi } from "./Scelte";

/** Si crea solo premendo «Crea»: prima bastava aprire e ogni prova lasciava una bozza senza titolo. */
export function NuovoCorsoDialog({ onCrea, onClose }: { onCrea: (corso: Corso) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [modelloId, setModelloId] = useState("");
  const [title, setTitle] = useState("");
  const [area, setArea] = useState<PortalArea>("procedure");
  const [audience, setAudience] = useState<PortalAudience>("tutti");
  const [creo, setCreo] = useState(false);
  const pronto = title.trim().length >= 2;

  const parti = (id: string) => {
    const modello = MODELLI_CORSO.find((m) => m.id === id);
    const prima = MODELLI_CORSO.find((m) => m.id === modelloId);
    setModelloId(id);
    // Il titolo scritto a mano resta: si cambia solo quello messo dal modello.
    if (!title.trim() || title === prima?.title) setTitle(modello?.title ?? "");
    if (modello) {
      setArea(modello.area);
      setAudience(modello.audience);
    }
  };

  const crea = async () => {
    setCreo(true);
    try {
      await onCrea(corsoNuovo({ title, area, audience, modello: MODELLI_CORSO.find((m) => m.id === modelloId) }));
    } catch {
      toast.error(t("Corso non creato. Riprova."));
      setCreo(false);
    }
  };

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !creo) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{t("Nuovo corso")}</DialogTitle>
        <DialogDescription>{t("Nasce come bozza: gli altri lo vedono solo quando lo pubblichi.")}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (pronto && !creo) void crea(); }}>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{t("Da dove parti")}</legend>
          <div className="divide-y rounded-lg border">
            {[{ id: "", title: "Corso vuoto", description: "Aggiungi tu file, link e testi." }, ...MODELLI_CORSO].map((m) => (
              <label key={m.id} className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 text-sm hover:bg-muted/50", modelloId === m.id && "bg-orange-50/70")}>
                <input type="radio" name="modello" className="mt-1 accent-orange-600" checked={modelloId === m.id} onChange={() => parti(m.id)} />
                <span className="min-w-0"><span className="block font-medium">{t(m.title)}</span><span className="block text-xs text-muted-foreground">{t(m.description)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-1.5">
          <Label htmlFor="nuovo-corso-titolo">{t("Titolo")}</Label>
          <Input id="nuovo-corso-titolo" value={title} maxLength={180} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SceltaArea value={area} onChange={setArea} />
          <SceltaPerChi value={audience} onChange={setAudience} />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={creo} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="submit" disabled={!pronto || creo}>{creo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Crea")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

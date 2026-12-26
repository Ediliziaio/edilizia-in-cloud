/** «Nuova» (23/12/2026): un nome, da dove si parte, e la dashboard è pronta. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ChiLaVede } from "@/components/dashboard/Modifica";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AmbitoScheda } from "@/hooks/useBlocchiSalvati";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { scriviBlocchi } from "@/lib/cruscotto/blocchi";
import { DOMANDE } from "@/lib/cruscotto/domande";
import { blocchiDelModello, iconaTinta, modelliPer } from "@/lib/cruscotto/modelli";
import { areeVisibili } from "@/lib/cruscotto/schede";
import { useSaveDashboard } from "@/lib/dashboardBuilder/hooks";
import { cn } from "@/lib/utils";

export function NuovaDashboard({ aperta, chiudi }: { aperta: boolean; chiudi: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const permessi = usePermissions();
  const salva = useSaveDashboard();
  const aree = areeVisibili(permessi);
  const modelli = modelliPer(aree);
  const [scelto, setScelto] = useState(modelli[0].id);
  // Finché non si scrive un nome, segue il modello.
  const [scritto, setScritto] = useState<string | null>(null);
  const [ambito, setAmbito] = useState<AmbitoScheda>("personal");
  const modello = modelli.find((m) => m.id === scelto) ?? modelli[0];
  const nome = scritto ?? (modello.id === "vuota" ? "" : t(modello.nome));

  const blocchi = blocchiDelModello(modello, aree);
  const contenuto = blocchi.flatMap((b) => (b.tipo === "numeri" ? b.voci.map((v) => v.id) : [b.id])).map((id) => DOMANDE[id]).filter(Boolean);

  const crea = async () => {
    try {
      const { dashboard_id } = await salva.mutateAsync({ name: nome.trim(), scope: ambito, icon: iconaTinta(modello.tinta), layout: { widgets: scriviBlocchi(blocchi) } });
      chiudi();
      navigate(`/azienda/cruscotto?d=${dashboard_id}${blocchi.length === 0 ? "&modifica=1" : ""}`);
    } catch {
      toast.error(t("Non creata: riprova."));
    }
  };

  return (
    <Dialog open={aperta} onOpenChange={(si) => { if (!si) chiudi(); }}>
      <DialogContent className="w-[min(44rem,calc(100vw-2rem))] max-w-none">
        <DialogHeader>
          <DialogTitle>{t("Nuova dashboard")}</DialogTitle>
          <DialogDescription>{t("Parti da una già pronta: dopo la cambi come vuoi.")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (nome.trim() && !salva.isPending) void crea(); }}>
          <div role="radiogroup" aria-label={t("Da dove parti")} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {modelli.map(({ id, nome: titolo, cosa, icona: Icona, tinta }) => (
              <button
                key={id} type="button" role="radio" aria-checked={id === modello.id} data-tinta={tinta} onClick={() => setScelto(id)}
                className={cn(
                  "flex min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  id === modello.id && "border-[color:var(--tinta)] bg-muted/40",
                )}
              >
                <span className="tinta-icona flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"><Icona aria-hidden="true" className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">{t(titolo)}</span>
                  <span className="block text-xs leading-snug text-muted-foreground">{t(cosa)}</span>
                </span>
              </button>
            ))}
          </div>
          {contenuto.length > 0 && (
            <p className="text-xs leading-relaxed text-muted-foreground"><span className="font-semibold text-foreground">{t("Risponde a")}</span>{" "}{contenuto.map((d) => t(d)).join(" ")}</p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="nome-dashboard">{t("Nome")}</Label>
            <Input id="nome-dashboard" value={nome} maxLength={60} onChange={(e) => setScritto(e.target.value)} />
          </div>
          <DialogFooter className="items-center gap-2 sm:justify-between">
            {permessi.isAdmin ? <ChiLaVede<AmbitoScheda> ambito={ambito} scegli={setAmbito} /> : <span />}
            <Button type="submit" disabled={!nome.trim() || salva.isPending}>{salva.isPending && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}{t("Crea")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

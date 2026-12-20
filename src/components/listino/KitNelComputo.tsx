/**
 * «Kit» nel computo dei preventivatori edili: si sceglie un kit (solo quelli di questo preventivatore e quelli per
 * tutti i preventivi), si vedono le sue voci col prezzo, e con un clic entrano nel computo in un capitolo col nome del
 * kit. Le regole della conversione stanno in `lib/listino/kitInComputo`.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBundlesList, type Bundle } from "@/hooks/useBundles";
import { kitValePer, type AmbitoKit } from "@/lib/listino/ambitoKit";
import { kitInComputo } from "@/lib/listino/kitInComputo";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Il preventivatore: decide quali kit si propongono. */
  dove: AmbitoKit;
  onAggiungi: (voci: PickedVoce[], kit: Bundle) => void;
}

const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" }).format(n);

export function KitNelComputo({ open, onOpenChange, dove, onAggiungi }: Props) {
  const tr = useT();
  const { bundles, isLoading } = useBundlesList(undefined, open);
  const [cerca, setCerca] = useState("");
  const [sceltoId, setSceltoId] = useState<string | null>(null);

  const kit = useMemo(() => bundles.filter((b) => b.attivo && kitValePer(b.vertical, dove) && (b.voci?.length ?? 0) > 0), [bundles, dove]);
  const visibili = useMemo(() => {
    const q = cerca.trim().toLocaleLowerCase("it");
    return q ? kit.filter((b) => `${b.nome} ${b.descrizione ?? ""}`.toLocaleLowerCase("it").includes(q)) : kit;
  }, [kit, cerca]);
  const scelto = kit.find((b) => b.id === sceltoId) ?? null;
  const anteprima = useMemo(() => (scelto ? kitInComputo(scelto) : null), [scelto]);

  const chiudi = (o: boolean) => { onOpenChange(o); if (!o) { setSceltoId(null); setCerca(""); } };

  return (
    <Dialog open={open} onOpenChange={chiudi}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Package className="h-5 w-5" aria-hidden="true" />{tr("Aggiungi un kit al computo")}</DialogTitle>
          <DialogDescription>{tr("Le voci del kit entrano in un capitolo col suo nome: poi si modificano una per una.")}</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento…")}</p>
        ) : kit.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            <p>{tr("Nessun kit per questo preventivo.")}</p>
            <p className="mt-1 text-xs">{tr("Si creano in Listino → Kit e pacchetti: «Si usa in» dice in quale preventivo compaiono.")}</p>
            <Button asChild variant="link" size="sm" className="mt-1"><Link to="/azienda/impostazioni/bundle">{tr("Apri Kit e pacchetti")}</Link></Button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="min-w-0 space-y-2">
              {kit.length > 6 && (
                <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca un kit")} aria-label={tr("Cerca un kit")} />
              )}
              <ul aria-label={tr("Kit")} className="max-h-[50vh] space-y-1 overflow-y-auto">
                {visibili.map((b) => {
                  const { totale } = kitInComputo(b);
                  return (
                    <li key={b.id}>
                      <button
                        type="button"
                        aria-pressed={b.id === sceltoId}
                        onClick={() => setSceltoId(b.id)}
                        className={cn("w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-muted/50", b.id === sceltoId && "border-primary bg-primary/5 ring-1 ring-primary")}
                      >
                        <span className="block font-medium">{b.nome}</span>
                        <span className="text-xs text-muted-foreground">
                          {tr(b.voci!.length === 1 ? "{n} voce" : "{n} voci", { n: b.voci!.length })}
                          {totale > 0 && <> · <span className="tabular-nums">{euro(totale)}</span></>}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {visibili.length === 0 && <li className="px-1 py-4 text-center text-sm text-muted-foreground">{tr("Nessun kit con questo nome.")}</li>}
              </ul>
            </div>

            <div className="min-w-0 rounded-md border bg-muted/20 p-3">
              {!scelto || !anteprima ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{tr("Scegli un kit per vedere le sue voci.")}</p>
              ) : (
                <>
                  <p className="mb-2 text-sm font-semibold">{scelto.nome}</p>
                  <table className="w-full text-sm">
                    <caption className="sr-only">{tr("Voci del kit {nome}", { nome: scelto.nome })}</caption>
                    <thead className="text-xs text-muted-foreground">
                      <tr><th className="py-1 text-left font-normal">{tr("Voce")}</th><th className="py-1 text-right font-normal">{tr("Q.tà")}</th><th className="py-1 text-right font-normal">{tr("Prezzo")}</th></tr>
                    </thead>
                    <tbody>
                      {anteprima.voci.map((v, i) => (
                        <tr key={i} className="border-t">
                          <td className="py-1 pr-2">{v.descrizione}</td>
                          <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{v.quantita ?? 1} {v.unita_misura}</td>
                          <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{v.prezzo_unitario > 0 ? euro(v.prezzo_unitario) : <span className="text-amber-700">{tr("da prezzare")}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {anteprima.saltate > 0 && (
                    <p className="mt-2 text-xs text-amber-700">{tr("{n} voci del kit non sono più nel listino e non entrano.", { n: anteprima.saltate })}</p>
                  )}
                  <p className="mt-2 border-t pt-2 text-right text-sm">
                    {Number(scelto.sconto_bundle_pct) > 0 && <span className="mr-2 text-xs text-muted-foreground">{tr("sconto")} {scelto.sconto_bundle_pct}%</span>}
                    {tr("Totale")} <span className="font-semibold tabular-nums">{euro(anteprima.totale)}</span>
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => chiudi(false)}>{tr("Annulla")}</Button>
          <Button
            disabled={!scelto || !anteprima || anteprima.voci.length === 0}
            onClick={() => { if (scelto && anteprima) { onAggiungi(anteprima.voci, scelto); chiudi(false); } }}
          >
            {anteprima && anteprima.voci.length > 0 ? tr("Aggiungi {n} voci", { n: anteprima.voci.length }) : tr("Aggiungi")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

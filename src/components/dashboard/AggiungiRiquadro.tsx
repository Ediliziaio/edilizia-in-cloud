/** «Aggiungi» (23/12/2026): tutto quello che si può mettere in una dashboard, area per area. Un clic aggiunge, un altro toglie. */
import { Check, Hash, Plus, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggiungiNumero, aggiungiRiquadro, chiaveNumero, chiaveRiquadro, type Blocco } from "@/lib/cruscotto/blocchi";
import { aspettoMetrica, misuraVisibile, MISURE_GRAFICO, MISURE_NUMERO, widgetDiMisura, type MisuraPronta } from "@/lib/cruscotto/misure";
import { aggiungiMisura, giaDentro, togli } from "@/lib/cruscotto/modificaBlocchi";
import { NUMERI, PANNELLI } from "@/lib/cruscotto/pannelli";
import { areeVisibili, SCHEDE } from "@/lib/cruscotto/schede";
import { TINTA_SCHEDA, type Tinta } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

interface Voce { id: string; nome: string; icona: LucideIcon; tinta: Tinta; metti: (b: readonly Blocco[]) => Blocco[] }

function Scelta({ voce: { nome, icona: Icona, tinta }, dentro, onClick }: { voce: Voce; dentro: boolean; onClick: () => void }) {
  const t = useT();
  const Segno = dentro ? Check : Plus;
  return (
    <button
      type="button" aria-pressed={dentro} data-tinta={tinta} onClick={onClick}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        dentro ? "border-[color:var(--tinta)] font-semibold text-foreground" : "text-foreground",
      )}
    >
      <span className="tinta-icona flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"><Icona aria-hidden="true" className="h-3.5 w-3.5" /></span>
      <span className="min-w-0 flex-1 truncate">{t(nome)}</span>
      <Segno aria-hidden="true" className={cn("h-4 w-4 shrink-0", dentro ? "text-[color:var(--tinta)]" : "text-muted-foreground/60")} />
    </button>
  );
}

function Gruppo({ titolo, voci, blocchi, cambia }: { titolo: string; voci: Voce[]; blocchi: readonly Blocco[]; cambia: (b: Blocco[]) => void }) {
  if (voci.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{titolo}</p>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {voci.map((v) => {
          const dentro = giaDentro(blocchi, v.id);
          return <Scelta key={v.id} voce={v} dentro={dentro} onClick={() => cambia(dentro ? togli(blocchi, v.id) : v.metti(blocchi))} />;
        })}
      </div>
    </div>
  );
}

export function AggiungiRiquadro({ aperto, chiudi, blocchi, cambia }: { aperto: boolean; chiudi: () => void; blocchi: readonly Blocco[]; cambia: (b: Blocco[]) => void }) {
  const t = useT();
  const permessi = usePermissions();
  const aree = areeVisibili(permessi);
  const misure = (elenco: readonly MisuraPronta[]): Voce[] => elenco.filter((m) => misuraVisibile(m, permessi)).map((m) => {
    const w = widgetDiMisura(m);
    return { id: w.id, nome: m.nome, ...aspettoMetrica(m.config.metric), metti: (b) => aggiungiMisura(b, w) };
  });
  const gruppo = (titolo: string, voci: Voce[]) => <Gruppo titolo={titolo} voci={voci} blocchi={blocchi} cambia={cambia} />;
  const altri = { numeri: misure(MISURE_NUMERO), grafici: misure(MISURE_GRAFICO) };

  return (
    <Dialog open={aperto} onOpenChange={(si) => { if (!si) chiudi(); }}>
      <DialogContent className="flex max-h-[88vh] w-[min(64rem,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle>{t("Aggiungi alla dashboard")}</DialogTitle>
          <DialogDescription>{t("Un clic aggiunge, un altro clic toglie.")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {SCHEDE.filter((s) => aree.has(s.id)).map(({ id, label, icon: Icona }) => (
            <section key={id} aria-label={t(label)} data-tinta={TINTA_SCHEDA[id]} className="space-y-3">
              <h3 className="flex items-center gap-2 text-base font-bold"><Icona aria-hidden="true" className="h-4 w-4 text-[color:var(--tinta)]" />{t(label)}</h3>
              {gruppo(t("Riquadri"), PANNELLI[id].filter((d) => d.id !== "sintesi" && !d.spento).map((d) => ({ id: chiaveRiquadro(id, d.id), nome: d.nome, icona: Icona, tinta: TINTA_SCHEDA[id], metti: (b) => aggiungiRiquadro(b, id, d.id) })))}
              {gruppo(t("Numeri"), NUMERI[id].map((n) => ({ id: chiaveNumero(id, n.id), nome: n.nome, icona: Hash, tinta: TINTA_SCHEDA[id], metti: (b) => aggiungiNumero(b, { id: chiaveNumero(id, n.id), area: id, numero: n.id }) })))}
            </section>
          ))}
          {(altri.numeri.length > 0 || altri.grafici.length > 0) && (
            <section aria-label={t("Altri numeri e grafici")} className="space-y-3">
              <h3 className="text-base font-bold">{t("Altri numeri e grafici")}</h3>
              {gruppo(t("Grafici"), altri.grafici)}
              {gruppo(t("Numeri"), altri.numeri)}
            </section>
          )}
        </div>
        <DialogFooter className="border-t px-5 py-3"><Button type="button" onClick={chiudi}>{t("Fatto")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

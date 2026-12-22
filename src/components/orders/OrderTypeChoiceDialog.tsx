/**
 * OrderTypeChoiceDialog — bivio iniziale "Nuova Commessa"
 * ──────────────────────────────────────────────────────
 * Quando c'è più di un tipo di commessa possibile, intercettiamo il click su
 * "Nuova Commessa" e mostriamo le scelte:
 *
 *   1. Commessa cliente (default, comportamento esistente)
 *      → /azienda/ordini/nuovo
 *      Si può spegnere in Impostazioni → Tipi di commessa: chi fa solo
 *      operazioni immobiliari non lavora su commessa per un cliente.
 *
 *   2. Lavoro per appaltatore — solo col Modulo Appaltatori
 *      → /azienda/ordini/nuovo-lavoro-appaltatore
 *      Sola manodopera commissionata da un'impresa committente.
 *
 *   3. Commessa generale — una scheda per ogni modello acceso in
 *      Impostazioni → Tipi di commessa (appalto, sviluppo, compravendita).
 *      Apre la finestra di creazione della generale (`onScegliGenerale`).
 *
 *   4. Commessa interna — un lavoro per te: nome e budget (`onScegliInterna`).
 *
 *   5. Valuta un'operazione — con sviluppo o compravendita accesi e il permesso
 *      di vedere i margini: il simulatore prima dell'acquisto
 *      → /azienda/ordini/simulatore
 *
 * Tre gruppi, come in Impostazioni: per un cliente, più lavori insieme, per te.
 *
 * Se non c'è niente da scegliere, questo componente NON viene mai montato
 * (l'OrdersList porta direttamente al flusso esistente).
 */
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { ArrowRight, Building, Building2, Calculator, HardHat, Layers, ShoppingCart, Warehouse, Wrench, type LucideIcon } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { DEFINIZIONI_MODELLI, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface OrderTypeChoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Modulo Appaltatori attivo: mostra «Lavoro per appaltatore». */
  appaltatore?: boolean;
  /** false = l'azienda non lavora su commessa per clienti: la scheda non compare. */
  commessaCliente?: boolean;
  /** Modelli di commessa generale accesi dall'azienda. */
  modelliGenerali?: ModelloGenerale[];
  onScegliGenerale?: (modello: ModelloGenerale) => void;
  /** Accesa dall'azienda: un lavoro per sé, senza cliente né prezzo. */
  commessaInterna?: boolean;
  onScegliInterna?: () => void;
}

const ICONE_GENERALE: Record<ModelloGenerale, LucideIcon> = { appalto: Layers, sviluppo: Building2, compravendita: Building2, manutenzione: Wrench, condominio: Building };

const SCHEDA = "group rounded-lg border border-border bg-card p-3 text-left transition-all hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Scheda({ icona: Icona, titolo, testo, tono = "primary" }: { icona: LucideIcon; titolo: string; testo: string; tono?: "primary" | "amber" }) {
  return (
    <div className="flex items-start gap-3">
      <div className={tono === "amber" ? "h-10 w-10 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0" : "h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"}>
        <Icona className={tono === "amber" ? "h-5 w-5 text-amber-600 dark:text-amber-500" : "h-5 w-5 text-primary"} />
      </div>
      <div className="min-w-0 flex-1">
        <h4 className="font-semibold text-sm leading-tight">{titolo}</h4>
        <p className="text-xs text-muted-foreground mt-1">{testo}</p>
      </div>
      <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1 group-hover:text-primary group-hover:translate-x-0.5 transition" />
    </div>
  );
}

function Gruppo({ titolo, children }: { titolo: string; children: ReactNode }) {
  return (
    <section aria-label={titolo}>
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{titolo}</h3>
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function OrderTypeChoiceDialog({ open, onOpenChange, appaltatore = false, commessaCliente = true, modelliGenerali = [], onScegliGenerale, commessaInterna = false, onScegliInterna }: OrderTypeChoiceDialogProps) {
  const t = useT();
  const permissions = usePermissions();
  const simulatore = (permissions.isAdmin || permissions.canViewMargins)
    && modelliGenerali.some((m) => m === "sviluppo" || m === "compravendita");
  const immobiliari = modelliGenerali.filter((m) => DEFINIZIONI_MODELLI[m].immobiliare);
  const insieme = modelliGenerali.filter((m) => !DEFINIZIONI_MODELLI[m].immobiliare);
  const generale = (m: ModelloGenerale) => (
    <button key={m} type="button" className={SCHEDA} onClick={() => { onOpenChange(false); onScegliGenerale?.(m); }}>
      <Scheda icona={ICONE_GENERALE[m]} titolo={t(DEFINIZIONI_MODELLI[m].nome)} testo={t(DEFINIZIONI_MODELLI[m].perChi)} />
    </button>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Che tipo di commessa vuoi creare?")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Scegli il flusso più adatto al lavoro che stai gestendo.")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {(commessaCliente || appaltatore) && (
            <Gruppo titolo={t("Per un cliente")}>
              {commessaCliente && (
                <Link to="/azienda/ordini/nuovo" onClick={() => onOpenChange(false)} className={SCHEDA}>
                  <Scheda icona={ShoppingCart} titolo={t("Commessa cliente")} testo={t("Un lavoro per un cliente: un cantiere, i suoi costi e le sue fatture. La scelta giusta quasi sempre.")} />
                </Link>
              )}
              {/* Sola manodopera: solo col Modulo Appaltatori. */}
              {appaltatore && (
                <Link to="/azienda/ordini/nuovo-lavoro-appaltatore" onClick={() => onOpenChange(false)} className={`${SCHEDA} hover:border-amber-500`}>
                  <Scheda icona={HardHat} tono="amber" titolo={t("Lavoro per appaltatore")}
                    testo={t("Sola manodopera commissionata da un'impresa committente: cantiere, descrizione, materiali e date.")} />
                </Link>
              )}
            </Gruppo>
          )}
          {insieme.length > 0 && <Gruppo titolo={t("Più lavori insieme")}>{insieme.map(generale)}</Gruppo>}
          {(commessaInterna || immobiliari.length > 0) && (
            <Gruppo titolo={t("Per te")}>
              {commessaInterna && (
                <button type="button" className={SCHEDA} onClick={() => { onOpenChange(false); onScegliInterna?.(); }}>
                  <Scheda icona={Warehouse} titolo={t("Commessa interna")} testo={t("Un lavoro per la tua azienda: capannone, showroom, magazzino. Senza cliente e senza prezzo.")} />
                </button>
              )}
              {immobiliari.map(generale)}
              {/* Prima di comprare: il simulatore, senza creare ancora la commessa. */}
              {simulatore && (
                <Link to="/azienda/ordini/simulatore" onClick={() => onOpenChange(false)} className={SCHEDA}>
                  <Scheda icona={Calculator} titolo={t("Valuta un'operazione")} testo={t("Prima di comprare: acquisto, costi, prezzi, tempi e mutuo. Vedi subito se conviene, poi la trasformi in commessa.")} />
                </Link>
              )}
            </Gruppo>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

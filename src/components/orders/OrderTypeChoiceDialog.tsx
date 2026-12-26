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
import { Calculator, ChevronRight, HardHat, ShoppingCart, Warehouse, type LucideIcon } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { DEFINIZIONI_MODELLI, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { ICONE_GENERALE } from "@/components/orders/generali/creazione/icone";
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

const SCHEDA = "group flex items-center gap-3 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Scheda({ icona: Icona, titolo, testo }: { icona: LucideIcon; titolo: string; testo: string }) {
  return (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10" aria-hidden="true"><Icona className="h-5 w-5 text-primary" /></span>
      <span className="min-w-0 flex-1">
        <h4 className="text-sm font-semibold leading-tight">{titolo}</h4>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{testo}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
    </>
  );
}

function Gruppo({ titolo, children }: { titolo: string; children: ReactNode }) {
  return (
    <section aria-label={titolo}>
      <h3 className="mb-2 text-[15px] font-bold text-[color:var(--blu)] dark:text-white">{titolo}</h3>
      <div className="grid gap-2.5 sm:grid-cols-2">{children}</div>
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
      <Scheda icona={ICONE_GENERALE[m]} titolo={t(DEFINIZIONI_MODELLI[m].nome)} testo={t(DEFINIZIONI_MODELLI[m].inBreve)} />
    </button>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ampiezza="modulo" struttura="scorrevole">
        <DialogHeader>
          <DialogTitle>{t("Che tipo di commessa vuoi creare?")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Scegli il flusso più adatto al lavoro che stai gestendo.")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {(commessaCliente || appaltatore) && (
            <Gruppo titolo={t("Per un cliente")}>
              {commessaCliente && (
                <Link to="/azienda/ordini/nuovo" onClick={() => onOpenChange(false)} className={SCHEDA}>
                  <Scheda icona={ShoppingCart} titolo={t("Commessa cliente")} testo={t("Un lavoro, un cantiere: va bene quasi sempre.")} />
                </Link>
              )}
              {/* Sola manodopera: solo col Modulo Appaltatori. */}
              {appaltatore && (
                <Link to="/azienda/ordini/nuovo-lavoro-appaltatore" onClick={() => onOpenChange(false)} className={SCHEDA}>
                  <Scheda icona={HardHat} titolo={t("Lavoro per appaltatore")}
                    testo={t("Solo manodopera per un'altra impresa.")} />
                </Link>
              )}
            </Gruppo>
          )}
          {insieme.length > 0 && <Gruppo titolo={t("Più lavori insieme")}>{insieme.map(generale)}</Gruppo>}
          {(commessaInterna || immobiliari.length > 0) && (
            <Gruppo titolo={t("Per te")}>
              {commessaInterna && (
                <button type="button" className={SCHEDA} onClick={() => { onOpenChange(false); onScegliInterna?.(); }}>
                  <Scheda icona={Warehouse} titolo={t("Commessa interna")} testo={t("Un lavoro per la tua azienda: capannone, showroom.")} />
                </button>
              )}
              {immobiliari.map(generale)}
              {/* Prima di comprare: il simulatore, senza creare ancora la commessa. */}
              {simulatore && (
                <Link to="/azienda/ordini/simulatore" onClick={() => onOpenChange(false)} className={SCHEDA}>
                  <Scheda icona={Calculator} titolo={t("Valuta un'operazione")} testo={t("Prima di comprare: vedi se conviene.")} />
                </Link>
              )}
            </Gruppo>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

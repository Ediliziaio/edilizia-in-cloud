import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowUpRight, CheckCircle2, ListChecks, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { formatCurrency } from "@/lib/formatters";
import { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EsitoAffidabilita } from "./AffidabilitaConto";

/** Un avviso è una frase; con `a` porta dove si sistema. */
export type AvvisoCommessa = string | { testo: string; nota?: string; azione: string; a: string };

type Props = {
  orderId: string;
  operativi: ReactNode;
  superati: number;
  totale: number;
  attesa: boolean;
  errore: boolean;
  avvisi: AvvisoCommessa[];
  /** Rate del cliente scadute e non incassate, IVA inclusa. */
  scaduto?: { importo: number; a: string };
  numeroOrdini: number;
  /** Quanto gli ordini tardivi portano nei costi, prima dei resi. */
  importoOrdini?: number;
  ordini: ReactNode;
};

export function BarraControlliCommessa({ orderId, operativi, superati, totale, attesa, errore, avvisi, scaduto, numeroOrdini, importoOrdini = 0, ordini }: Props) {
  const t = useT();
  const dati = useAffidabilitaConto(orderId);
  const [scheda, scegli] = useState<string | null>(null);
  const origine = useRef<HTMLButtonElement | null>(null);
  const apri = (nome: string, button: HTMLButtonElement) => {
    origine.current = button;
    scegli(nome);
  };
  const inCorso = attesa || dati.isLoading;
  const incompleto = dati.visibile && !dati.isLoading && (dati.isError || !dati.esito?.completo || dati.parziale);
  const daControllare = avvisi.length > 0 || (dati.visibile && !!dati.esito?.daSistemare) || incompleto;
  const conOrdini = numeroOrdini > 0 && !!ordini;
  const corrente = scheda === "ordini" && !conOrdini ? "verifiche" : scheda;
  const azione = "inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 font-medium hover:bg-muted focus-visible:ring-2";
  return (
    <Dialog open={scheda != null} onOpenChange={open => { if (!open) scegli(null); }}>
      <div className="mb-3 flex flex-wrap items-center gap-1 rounded-lg border bg-background px-2 py-1 text-xs">
        <span className="mr-auto inline-flex items-center gap-1.5 px-1 font-semibold">
          <ListChecks className="h-4 w-4 text-muted-foreground" aria-hidden />{t("Controllo commessa")}
        </span>
        <button type="button" className={azione} aria-haspopup="dialog" onClick={e => apri("operativi", e.currentTarget)}>
          {inCorso ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> :
            errore || superati < totale ? <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> :
            /* Verde solo se non resta altro da guardare: i dati compilati non dicono che la commessa va bene. */
            <CheckCircle2 className={"h-3.5 w-3.5 " + (daControllare || conOrdini || scaduto ? "text-muted-foreground" : "text-emerald-600")} />}
          Operativi {!attesa && !errore && <span className="tabular-nums">{superati}/{totale}</span>}
        </button>
        {scaduto && <Link to={scaduto.a}
          className={azione + " bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-200"}>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          {t("Scaduto da incassare")} <strong className="whitespace-nowrap tabular-nums">{formatCurrency(scaduto.importo)}</strong>
        </Link>}
        {conOrdini && <button type="button" aria-haspopup="dialog" onClick={e => apri("ordini", e.currentTarget)}
          className={azione + " bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-200"}>
          {numeroOrdini} {numeroOrdini === 1 ? "ordine" : "ordini"} dopo fine lavori{importoOrdini > 0 && <strong className="whitespace-nowrap tabular-nums">{formatCurrency(importoOrdini)}</strong>}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </button>}
        <button type="button" aria-haspopup="dialog" onClick={e => apri("verifiche", e.currentTarget)}
          className={azione + " text-primary"}>
          {daControllare && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden />}
          {daControllare ? "Verifiche aperte" : "Verifiche economiche"}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <DialogContent ampiezza="modulo" struttura="scorrevole" onCloseAutoFocus={e => {
        if (origine.current?.isConnected) { e.preventDefault(); origine.current.focus({ preventScroll: true }); }
      }}>
        <DialogHeader>
          <DialogTitle>{t("Controllo commessa")}</DialogTitle>
          <DialogDescription>Controlla i dati che incidono sul risultato e le attività da completare.</DialogDescription>
        </DialogHeader>
        <Tabs value={corrente ?? "verifiche"} onValueChange={scegli}>
          <TabsList>
            <TabsTrigger value="verifiche">Verifiche economiche</TabsTrigger>
            {conOrdini && <TabsTrigger value="ordini">Ordini dopo fine lavori ({numeroOrdini})</TabsTrigger>}
            <TabsTrigger value="operativi">Controlli operativi</TabsTrigger>
          </TabsList>
          <TabsContent value="verifiche" className="mt-4 space-y-3">
            {avvisi.length > 0 && <ul className="divide-y rounded-lg border">
              {avvisi.map(avviso => {
                const v = typeof avviso === "string" ? { testo: avviso } : avviso;
                return <li key={v.testo} className="flex items-start gap-2 px-3 py-2 text-sm">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                  <span className="min-w-0">{v.testo}
                    {"nota" in v && v.nota && <span className="block text-muted-foreground">{v.nota}</span>}
                    {"a" in v && <Link className="block text-primary hover:underline" to={v.a}>{v.azione}</Link>}
                  </span>
                </li>;
              })}
            </ul>}
            <EsitoAffidabilita dati={dati} soloAvvisi apertoAllInizio />
            {!daControllare && !inCorso && <p className="text-sm text-muted-foreground">
              {conOrdini ? "Verifica gli ordini emessi dopo la fine lavori." : "Nessun avviso per i dati disponibili."}
            </p>}
          </TabsContent>
          {conOrdini && <TabsContent value="ordini" className="mt-4">{ordini}</TabsContent>}
          <TabsContent value="operativi" className="mt-4 space-y-3 text-sm">
            <p className="text-muted-foreground">{t("Questi controlli dicono se i dati ci sono, non se la commessa guadagna.")}</p>
            {operativi}</TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

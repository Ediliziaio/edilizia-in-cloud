import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banknote, Check, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { annullaSaldoRicevuta, registraSaldoRicevuta, messaggioPagamentoRicevuta, type PagamentoRicevuta } from "@/lib/fatturazione/saldoRapidoRicevuta";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { SceltaPagamentoRicevuta, pagamentoCompleto, useContoEffettivo, useMetodoRate } from "@/components/fatturazione/SceltaPagamentoRicevuta";
import { formatDateShort } from "@/lib/formatters";
import { queryKeys } from "@/lib/queryKeys";
import { eNotaDiCredito, nonSiPaga } from "@/lib/fatturazione/noteDiCredito";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * «L'ho pagata» sulle fatture dei fornitori, con un clic. La data sta sulla fattura
 * (`pagata_il`); se la fattura è contabilizzata e ha le rate, anche le rate diventano
 * pagate e con loro costo e scadenzario. Vale per chi
 * fattura con Edilizia in Cloud e per chi importa da un altro programma.
 */

/** Il tipo della fattura ricevuta in parole: i gestionali passano sigle diverse. */
const TIPI_RICEVUTA: Record<string, string> = {
  expense: "Fattura",
  TD01: "Fattura",
  TD02: "Acconto",
  TD03: "Acconto parcella",
  TD04: "Nota di credito",
  passive_credit_note: "Nota di credito",
  TD05: "Nota di debito",
  TD06: "Parcella",
  TD16: "Reverse charge",
  TD17: "Autofattura servizi estero",
  TD18: "Autofattura beni UE",
  TD19: "Autofattura beni extra UE",
  TD24: "Fattura differita",
  TD25: "Fattura differita",
  TD26: "Cessione beni ammortizzabili",
  TD27: "Autoconsumo",
  self_invoice: "Autofattura",
};

export function etichettaTipoRicevuta(tipo: string | null | undefined): string {
  if (!tipo) return "—";
  return TIPI_RICEVUTA[tipo] ?? tipo;
}

/** Una nota di credito del fornitore non si paga: riduce quello che gli devi. */
export function isNotaCreditoRicevuta(tipo: string | null | undefined): boolean {
  return eNotaDiCredito(tipo);
}

export function useSegnaRicevutaPagata() {
  const t = useT();
  const queryClient = useQueryClient();
  const invalida = () => {
    refreshFinancialQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["fatture-ricevute-pagamento"] });
    void queryClient.invalidateQueries({ queryKey: ["fatture-ricevute"] });
    void queryClient.invalidateQueries({ queryKey: ["fattura-ricevuta-riepilogo"] });
    // Le rate pagate spostano costi, scadenzario e cassa.
    void queryClient.invalidateQueries({ queryKey: queryKeys.costs.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.scadenzario.all });
    void queryClient.invalidateQueries({ queryKey: ["cashflow"] });
  };
  return useMutation({
    mutationFn: async ({ id, pagata, data, pagamento }: { id: string; pagata: boolean; numero?: string; data?: string; pagamento?: PagamentoRicevuta }) => {
      if (pagata) return registraSaldoRicevuta(id, data ?? null, pagamento);
      await annullaSaldoRicevuta(id);
      return null;
    },
    onSuccess: (annullamento, { id, pagata, numero }) => {
      invalida();
      if (pagata && !annullamento) {
        toast.success(t("Fattura {numero} già saldata", { numero: numero ?? "" }));
        return;
      }
      const messaggio = pagata ? t("Fattura {numero}: pagata", { numero: numero ?? "" }) : t("Fattura {numero}: saldo annullato", { numero: numero ?? "" });
      toast.success(messaggio, annullamento ? {
        action: {
          label: t("Annulla"),
          onClick: () => {
            void annullaSaldoRicevuta(id, annullamento).then(invalida)
              .catch((e) => toast.error(t("Non annullato"), { description: messaggioPagamentoRicevuta(e) }));
          },
        },
      } : undefined);
    },
    onError: (e) => toast.error(t("Pagamento non aggiornato"), { description: messaggioPagamentoRicevuta(e) }),
  });
}

/**
 * «Risulta pagata, ma non compare nessun movimento» (30/11/2026). Dentro il pannello della
 * fattura il comando «Togli il pagamento» sta sulla riga del movimento: se la data del saldo è
 * l'unica cosa scritta, di righe non ce n'è e non c'era niente da togliere. Questo è lo stesso
 * comando della pastiglia verde in elenco, messo dove la fattura si guarda.
 */
export function TogliSaldoRicevuta({ id, numero, tipo }: { id: string; numero: string; tipo: string }) {
  const t = useT();
  const segna = useSegnaRicevutaPagata();
  const inCorso = segna.isPending && segna.variables?.id === id;
  if (nonSiPaga(tipo)) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 gap-1 px-2 text-xs"
      disabled={inCorso}
      onClick={() => segna.mutate({ id, pagata: false, numero })}
    >
      {inCorso ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
      {t("Togli il pagamento")}
    </Button>
  );
}

/** Le parole, in un posto solo: se il titolare ne preferisce altre, si cambiano qui. */
export const PAROLE_PAGAMENTO_RICEVUTA = { fatto: "Pagata", azione: "Segna pagata", annulla: "annulla il saldo" };

/**
 * Tre forme, una per posto:
 * - `chip`: nella colonna Stato, solo quando è pagata («Pagata 15/10», clic per tornare indietro);
 * - `icona`: tra le azioni della riga, solo quando è da pagare (una spunta, senza testo);
 * - `pulsante`: nella scheda da telefono, sempre, con le parole.
 */
export function PagamentoRicevutaCella({
  id, numero, tipo, pagataIl, forma = "pulsante",
}: { id: string; numero: string; tipo: string; pagataIl: string | null | undefined; forma?: "chip" | "icona" | "pulsante" }) {
  const t = useT();
  const segna = useSegnaRicevutaPagata();
  const [chiedi, setChiedi] = useState(false);
  const inCorso = segna.isPending && segna.variables?.id === id;
  if (nonSiPaga(tipo)) return null;
  const P = PAROLE_PAGAMENTO_RICEVUTA;
  const finestra = chiedi && (
    <SegnaRicevutaPagataDialog id={id} numero={numero} onClose={() => setChiedi(false)}
      onConferma={(data, pagamento) => { setChiedi(false); segna.mutate({ id, pagata: true, numero, data, pagamento }); }} />
  );
  if (pagataIl) {
    if (forma === "icona") return null;
    return (
      <button
        type="button"
        disabled={inCorso}
        onClick={() => segna.mutate({ id, pagata: false, numero })}
        title={`${t(P.fatto)} · ${t(P.annulla)}`}
        className="group inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
      >
        {inCorso ? <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin" /> : <Check className="h-2.5 w-2.5 shrink-0 group-hover:hidden" />}
        {!inCorso && <Undo2 className="hidden h-2.5 w-2.5 shrink-0 group-hover:inline" />}
        {t(P.fatto)} {formatDateShort(pagataIl)}
      </button>
    );
  }
  if (forma === "chip") return null;
  if (forma === "icona") {
    return (
      <><Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0"
        disabled={inCorso}
        onClick={() => setChiedi(true)}
        title={t(P.azione)}
        aria-label={t("{azione}: fattura {numero}", { azione: t(P.azione), numero: String(numero ?? "") })}
      >
        {inCorso ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
      </Button>
      {finestra}</>
    );
  }
  return (
    <><Button
      variant="outline"
      size="sm"
      disabled={inCorso}
      onClick={() => setChiedi(true)}
      className={cn("h-8 gap-1 px-2.5 text-xs")}
    >
      {inCorso ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      {t(P.azione)}
    </Button>
    {finestra}</>
  );
}

/**
 * «Segna pagata» chiede con cosa (11/12/2026): data, metodo (dalla rata) e conto. Il conto
 * serve alla riconciliazione per ritrovare il movimento in banca; se ce n'è uno solo è già
 * scelto, e la conferma resta un clic.
 */
export function SegnaRicevutaPagataDialog({ id, numero, onClose, onConferma }: {
  id: string; numero: string; onClose: () => void;
  onConferma: (data: string, pagamento: PagamentoRicevuta) => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId() ?? undefined;
  const oggi = new Date().toLocaleDateString("en-CA");
  const [data, setData] = useState(oggi);
  const [metodoScelto, setMetodo] = useState<string | null>(null);
  const [contoScelto, setConto] = useState("");
  const metodoRate = useMetodoRate(id, true);
  const metodo = metodoScelto ?? metodoRate.data ?? "bonifico";
  const effettivo = useContoEffettivo(companyId, metodo, contoScelto);
  const pagamento = pagamentoCompleto(metodo, effettivo.conto, effettivo.disponibili);
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent struttura="contenuta" ampiezza="modulo" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(PAROLE_PAGAMENTO_RICEVUTA.azione)} · {numero}</DialogTitle>
          <DialogDescription>{t("Con cosa hai pagato? Il conto serve a ritrovare il movimento in banca.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="pagamento-ricevuta-data">{t("Data di pagamento")}</Label>
            <Input id="pagamento-ricevuta-data" type="date" max={oggi} value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <SceltaPagamentoRicevuta companyId={companyId} metodo={metodo} onMetodo={setMetodo} conto={effettivo.valore} onConto={setConto} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={!pagamento || !dataValida || !effettivo.pronto} onClick={() => pagamento && onConferma(data, pagamento)}>
            {t(PAROLE_PAGAMENTO_RICEVUTA.azione)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

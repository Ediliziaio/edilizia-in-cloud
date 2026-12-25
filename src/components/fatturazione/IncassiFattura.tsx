import { usePaymentsAuthorization } from "@/hooks/usePaymentsAuthorization";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CreditCard, Landmark, Loader2, Undo2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { METODI_INCASSO, residuoDaIncassare } from "@/lib/fatturazione/incassi";
import {
  descriviPagamentoBanca,
  giornoMese,
  incassiSenzaBonifico,
  type IncassoFattura,
} from "@/lib/fatturazione/abbinaBanca";
import {
  useAnnullaIncasso,
  useAnnullaPagamentoImportata,
  useIncassiFattura,
  usePagamentiFatturaImportata,
} from "@/hooks/useIncassiFattura";
import { SegnaPagataDialog } from "@/components/fatturazione/SegnaPagataDialog";
import { AbbinaBonificoDialog } from "@/components/fatturazione/AbbinaBonificoDialog";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Gli incassi della fattura, dalla fattura (30/10/2026): lo storico, «Annulla»
// su ciascuno (storna_incasso_atomico: la fattura torna da incassare o in
// parte), «Segna pagata» e «Abbina al bonifico». Vale anche dopo l'invio allo
// SDI: lo stato del pagamento non è un dato fiscale.

const etichettaMetodo = (m: string | null) =>
  METODI_INCASSO.find((x) => x.value === m)?.label ?? (m ? m.charAt(0).toUpperCase() + m.slice(1) : "");

interface Props {
  doc: DocumentoFiscale;
  /** Si può ancora registrare un incasso (tipo e stato giusti, residuo > 0). */
  pagabile: boolean;
}

/** La fattura nativa: storico da incassi_fattura, annullo con storna_incasso_atomico. */
export function IncassiFattura({ doc, pagabile }: Props) {
  const payments=usePaymentsAuthorization();
  const incassi = useIncassiFattura(doc.id);
  const annulla = useAnnullaIncasso();
  const [pagaAperto, setPagaAperto] = useState(false);
  const [abbinaAperto, setAbbinaAperto] = useState(false);

  const elenco = incassi.data ?? [];
  const residuo = residuoDaIncassare(doc);
  // Il bonifico si abbina se resta da incassare, o se c'è un incasso fatto a mano ancora senza bonifico.
  const abbinabile = pagabile || (residuo <= 0 && incassiSenzaBonifico(elenco).length > 0
    && !["annullata", "stornata", "bozza"].includes(doc.stato));

  return (
    <>
      <PannelloIncassi
        incassi={elenco}
        caricamento={incassi.isLoading}
        errore={incassi.isError ? (incassi.error as Error).message : null}
        stato={doc.stato === "pagata" ? "pagata" : doc.stato === "parzialmente_pagata" ? "parziale" : "altro"}
        puoSegnarePagata={pagabile&&(!payments.scoped||payments.receive)}
        puoAbbinare={abbinabile&&(!payments.scoped||payments.link)}
        onSegnaPagata={() => setPagaAperto(true)}
        onAbbina={() => setAbbinaAperto(true)}
        puoAnnullare={()=>payments.reverseReceipt}
        onAnnulla={(i) => annulla.mutate(i.id)}
        annullaInCorso={annulla.isPending}
      />
      <SegnaPagataDialog open={pagaAperto} onOpenChange={setPagaAperto} fatture={[doc]} />
      <AbbinaBonificoDialog open={abbinaAperto} onOpenChange={setAbbinaAperto} doc={doc} incassi={elenco} />
    </>
  );
}

/**
 * La fattura importata da un gestionale: lo stesso pannello delle native, con
 * lo storico dei pagamenti registrati in app e «Annulla» (toglie il pagamento
 * qui e su Fatture in Cloud). Saldo e acconto restano le azioni dell'hub.
 */
export function IncassiFatturaImportata({
  invoiceId,
  stato,
  soloLettura = false,
}: {
  invoiceId: string;
  /** Chi guarda soltanto vede lo storico senza «Annulla». */
  soloLettura?: boolean;
  /** Dal pagato della fattura: 'pagata', 'parziale' o 'altro'. */
  stato: PannelloIncassiProps["stato"];
}) {
  const payments=usePaymentsAuthorization();
  const pagamenti = usePagamentiFatturaImportata(invoiceId);
  const annulla = useAnnullaPagamentoImportata();
  return (
    <PannelloIncassi
      incassi={pagamenti.data ?? []}
      caricamento={pagamenti.isLoading}
      errore={pagamenti.isError ? (pagamenti.error as Error).message : null}
      stato={stato}
      puoSegnarePagata={false}
      puoAbbinare={false}
      onSegnaPagata={() => undefined}
      onAbbina={() => undefined}
      puoAnnullare={()=>!soloLettura && (!payments.scoped||payments.reverseReceipt)}
        onAnnulla={(i) => annulla.mutate(i.id)}
      annullaInCorso={annulla.isPending}
    />
  );
}

export interface PannelloIncassiProps {
  incassi: IncassoFattura[];
  caricamento: boolean;
  errore: string | null;
  /** Lo stato del pagamento, comune a fatture native e importate. */
  stato: "pagata" | "parziale" | "altro";
  puoSegnarePagata: boolean;
  puoAbbinare: boolean;
  onSegnaPagata: () => void;
  onAbbina: () => void;
  /** Chiamato dopo la conferma. */
  onAnnulla: (incasso: IncassoFattura) => void;
  puoAnnullare?: (incasso: IncassoFattura) => boolean;
  annullaInCorso: boolean;
}

/**
 * Storico, annulla, segna pagata, abbina: solo l'aspetto. La fattura nativa
 * lo alimenta con le sue RPC; quella importata da un gestionale può fare lo
 * stesso con il suo registro, e le due si vedono uguali.
 */
export function PannelloIncassi({
  incassi: elenco,
  caricamento,
  errore,
  stato,
  puoSegnarePagata,
  puoAbbinare,
  onSegnaPagata,
  onAbbina,
  onAnnulla,
  puoAnnullare,
  annullaInCorso,
}: PannelloIncassiProps) {
  const t = useT();
  const [daAnnullare, setDaAnnullare] = useState<IncassoFattura | null>(null);
  const statoBanca = descriviPagamentoBanca(
    stato === "pagata" ? "pagata" : stato === "parziale" ? "parzialmente_pagata" : "",
    elenco,
  );

  return (
    <div className="space-y-3">
      {statoBanca && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <Landmark className="h-3.5 w-3.5" /> {statoBanca}
        </p>
      )}

      {caricamento ? (
        <div className="flex justify-center py-2">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      ) : errore ? (
        <p className="text-xs text-muted-foreground">{errore}</p>
      ) : elenco.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("Nessun incasso registrato.")}</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm" aria-label={t("Incassi registrati")}>
          {elenco.map((i) => (
            <li key={i.id} className="flex items-start justify-between gap-2 p-2.5">
              <div className="min-w-0">
                <p className="font-medium tabular-nums">
                  {formatCurrency(i.importo)}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {formatDateShort(i.data_movimento)}
                    {i.metodo ? ` · ${etichettaMetodo(i.metodo)}` : ""}
                  </span>
                </p>
                {i.bonifico_id ? (
                  <p className="truncate text-xs text-emerald-700" title={i.bonifico_descrizione ?? undefined}>
                    {t("Abbinato al bonifico del {data}", { data: String(giornoMese(i.bonifico_data) ?? "") })}
                    {i.abbinamento === "auto" ? ` ${t("(automatico)")}` : ""}
                  </p>
                ) : i.parlante ? (
                  <p className="text-xs text-muted-foreground">{t("Bonifico con ritenuta")}</p>
                ) : null}
              </div>
              {i.parlante ? (
                <Button asChild variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs">
                  <Link to="/azienda/documenti?tab=incassi">{t("Registro")}</Link>
                </Button>
              ) : (!puoAnnullare || puoAnnullare(i)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs text-destructive hover:text-destructive"
                  onClick={() => setDaAnnullare(i)}
                  disabled={annullaInCorso}
                  aria-label={t("Annulla incasso di {importo}", { importo: formatCurrency(i.importo) })}
                >
                  <Undo2 className="mr-1 h-3.5 w-3.5" /> {t("Annulla")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {(puoSegnarePagata || puoAbbinare) && (
        <div className="flex gap-2">
          {puoSegnarePagata && (
            <Button variant="outline" size="sm" className="flex-1" onClick={onSegnaPagata}>
              <CreditCard className="mr-1 h-4 w-4" /> {t("Registra incasso")}
            </Button>
          )}
          {puoAbbinare && (
            <Button variant="outline" size="sm" className="flex-1" onClick={onAbbina}>
              <Landmark className="mr-1 h-4 w-4" /> {t("Abbina al bonifico")}
            </Button>
          )}
        </div>
      )}

      <AlertDialog open={!!daAnnullare} onOpenChange={(o) => !o && setDaAnnullare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Annullare l'incasso?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {daAnnullare &&
                t("L'incasso di {importo} del {data} esce da registro incassi, prima nota e scadenzario, e la fattura torna da incassare per questa cifra.", { importo: formatCurrency(daAnnullare.importo), data: formatDateShort(daAnnullare.data_movimento) })}
              {daAnnullare?.bonifico_id && ` ${t("Il bonifico torna da abbinare in Tesoreria.")}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia com'è")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (daAnnullare) onAnnulla(daAnnullare);
                setDaAnnullare(null);
              }}
            >
              {t("Annulla incasso")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Dal menu «⋯» dell'elenco: lo stesso pannello in una finestra. */
export function IncassiFatturaDialog({
  doc,
  pagabile,
  onOpenChange,
}: {
  doc: DocumentoFiscale | null;
  pagabile: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Dialog open={!!doc} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {doc && (
          <>
            <DialogHeader>
              <DialogTitle>{t("Incassi · fattura n. {numero}", { numero: String(doc.numero ?? "") })}</DialogTitle>
              <DialogDescription>{t("Incassato {incassato} di {totale}", { incassato: formatCurrency(doc.importo_pagato ?? 0), totale: formatCurrency(doc.totale_da_pagare ?? 0) })}</DialogDescription>
            </DialogHeader>
            <IncassiFattura doc={doc} pagabile={pagabile} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

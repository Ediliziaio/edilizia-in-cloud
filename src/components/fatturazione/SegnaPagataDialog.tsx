import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { DialogBody as CorpoDialogOperativo, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import {
  METODI_INCASSO,
  metodoIncassoDaCodice,
  residuoDaIncassare,
} from "@/lib/fatturazione/incassi";
import { useSegnaPagata } from "@/hooks/useMovimentiCassa";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiCampoIncasso, leggiDisponibilitaQuoteIncasso, verificaQuoteIncasso } from "@/lib/fatturazione/quoteIncasso";
import { RipartisciIncasso } from "@/components/fatturazione/RipartisciIncasso";

// «Segna pagata» su una fattura o su una selezione (25/09/2026): chiede metodo
// e data, poi registra un incasso vero per ciascuna (registra_incasso_atomico).

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Le fatture da incassare: una (dettaglio, elenco) o tante (selezione). */
  fatture: DocumentoFiscale[];
  /** Selezionate ma non incassabili (bozze, già pagate, preventivi…): solo per dirlo. */
  escluse?: number;
  /** Dopo la registrazione (per esempio: svuotare la selezione). */
  onFatto?: () => void;
}

const oggi = () => new Date().toLocaleDateString("en-CA");

/** Il metodo della fattura; per una selezione, quello comune a tutte, altrimenti bonifico. */
function metodoPredefinito(fatture: DocumentoFiscale[]): string {
  const metodi = new Set(
    fatture.map((f) => metodoIncassoDaCodice(f.metodo_pagamento_codice)),
  );
  return metodi.size === 1 ? [...metodi][0] : "bonifico";
}

export function SegnaPagataDialog({
  open,
  onOpenChange,
  fatture,
  escluse = 0,
  onFatto,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent struttura="contenuta" ampiezza="modulo" className="sm:max-w-md">
        {/* Montato a ogni apertura: metodo e data ripartono dalla fattura e da oggi. */}
        {open && (
          <ModuloIncasso
            fatture={fatture}
            escluse={escluse}
            onOpenChange={onOpenChange}
            onFatto={onFatto}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ModuloIncasso({
  fatture,
  escluse,
  onOpenChange,
  onFatto,
}: Omit<Props, "open"> & { escluse: number }) {
  const tr = useT();
  const segnaPagata = useSegnaPagata();
  const registrazioneInCorso = useRef(false);
  const companyId = useEffectiveCompanyId();
  const [metodo, setMetodo] = useState(() => metodoPredefinito(fatture));
  const [data, setData] = useState(oggi);

  const una = fatture.length === 1 ? fatture[0] : null;
  const totale = fatture.reduce((t, f) => t + residuoDaIncassare(f), 0);
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi();
  // Una fattura sola: si può incassare anche solo una parte (acconto, rata).
  const residuoUna = una ? residuoDaIncassare(una) : 0;
  const [importoTesto, setImportoTesto] = useState(() => (una ? residuoUna.toFixed(2) : ""));
  const scritto = leggiCampoIncasso(importoTesto);
  const centesimi = scritto || 0;
  const importo = centesimi / 100;
  const importoValido = !una || (importo > 0 && importo <= residuoUna + 0.005);
  const [importiQuote, setImportiQuote] = useState<Record<string, string>>({});
  const disponibilita = useQuery({
    queryKey: ["quote-incasso-disponibili", companyId, una?.id],
    enabled: !!companyId && !!una,
    queryFn: async () => {
      const { data: risultato, error } = await supabase.rpc("quote_incasso_commesse_disponibili" as never, {
        p_company: companyId,
        p_doc: una!.id,
      } as never);
      if (error) throw error;
      return leggiDisponibilitaQuoteIncasso(risultato);
    },
  });
  const configurazioneQuote = disponibilita.data;
  const scelte = configurazioneQuote?.richiedeQuote && !configurazioneQuote.daVerificare
    ? verificaQuoteIncasso(configurazioneQuote.commesse, importiQuote, centesimi)
    : null;
  const quotePronte = !una || (!!configurazioneQuote &&
    (!configurazioneQuote.richiedeQuote || (!configurazioneQuote.daVerificare && !!scelte?.valido)));

  const registra = () => {
    if (registrazioneInCorso.current || segnaPagata.isPending || fatture.length === 0 || !dataValida || !importoValido || !quotePronte) return;
    registrazioneInCorso.current = true;
    segnaPagata.mutate(
      { fatture, metodo, data, importo: una ? importo : undefined, quote: scelte?.quote },
      {
        onSettled: () => { registrazioneInCorso.current = false; },
        onSuccess: () => {
          onOpenChange(false);
          onFatto?.();
        },
      },
    );
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {una || fatture.length === 0
            ? tr("Segna pagata")
            : tr("Segna pagate {n} fatture", { n: fatture.length })}
        </DialogTitle>
        {/* Mobile: la spiegazione resta solo per i lettori di schermo. */}
        <DialogDescription className="max-sm:sr-only">
          {fatture.length === 0
            ? tr("Nessuna delle fatture selezionate ha qualcosa da incassare.")
            : una
              ? tr("Registra l'incasso della fattura n. {numero} (da incassare {importo}), tutto o in parte: entra nel registro incassi e in prima nota, e aggiorna la scadenza.", { numero: String(una.numero ?? ""), importo: formatCurrency(residuoDaIncassare(una)) })
              : tr("Un incasso per fattura, per quanto resta da incassare: {totale} in tutto. Entrano nel registro incassi e in prima nota, e chiudono le scadenze.", { totale: formatCurrency(totale) })}
        </DialogDescription>
      </DialogHeader>
      <CorpoDialogOperativo>

      {escluse > 0 && (
        <p className="text-xs text-muted-foreground">
          {escluse === 1
            ? tr("1 documento selezionato non si può incassare (bozza, già pagato, preventivo…) e resta com'è.")
            : tr("{n} documenti selezionati non si possono incassare (bozze, già pagati, preventivi…) e restano come sono.", { n: String(escluse ?? "") })}
        </p>
      )}

      {una && (
        <div className="space-y-1.5">
          <Label htmlFor="incasso-importo">{tr("Importo incassato")}</Label>
          <CampoNumeroIT id="incasso-importo" testo={importoTesto} onTesto={setImportoTesto} leggi={leggiCampoIncasso} />
          {Number.isNaN(scritto) ? null : !importoValido ? (
            <p className="text-xs text-destructive">{tr("Da 0,01 a {importo}: quanto resta da incassare.", { importo: formatCurrency(residuoUna) })}</p>
          ) : importo < residuoUna - 0.005 ? (
            <p className="text-xs text-muted-foreground">{tr("Incasso parziale: restano {importo} da incassare.", { importo: formatCurrency(residuoUna - importo) })}</p>
          ) : null}
        </div>
      )}

      {una && disponibilita.isLoading && <p className="text-xs text-muted-foreground">{tr("Caricamento…")}</p>}
      {una && disponibilita.isError && <p role="alert" className="text-xs text-destructive">{tr("Ripartizione dell'incasso non disponibile.")}</p>}
      {configurazioneQuote?.richiedeQuote && configurazioneQuote.daVerificare && (
        <p role="alert" className="text-xs text-destructive">{tr("Verifica le quote della fattura prima di registrare l'incasso.")}</p>
      )}
      {configurazioneQuote?.richiedeQuote && !configurazioneQuote.daVerificare && (
        <RipartisciIncasso commesse={configurazioneQuote.commesse} importi={importiQuote}
          totaleCentesimi={centesimi} onChange={setImportiQuote} />
      )}

      {fatture.length > 0 && (
        <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="incasso-metodo">{tr("Metodo")}</Label>
            <Select value={metodo} onValueChange={setMetodo}>
              <SelectTrigger id="incasso-metodo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METODI_INCASSO.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="incasso-data">
              {tr("Data")}<span className="max-sm:hidden"> {tr("dell'incasso")}</span>
            </Label>
            <Input
              id="incasso-data"
              type="date"
              value={data}
              max={oggi()}
              onChange={(e) => setData(e.target.value)}
            />
            {!dataValida && (
              <p className="text-xs text-destructive">
                {tr("Scegli una data non futura.")}
              </p>
            )}
          </div>
        </div>
      )}

      {fatture.length > 0 && metodo === "bonifico" && (
        <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900">
          {tr("Hai ricevuto un bonifico parlante con ritenuta?")}{" "}
          <Link
            className="font-medium underline"
            to="/azienda/documenti?tab=incassi"
            onClick={() => onOpenChange(false)}
          >
            {tr("Usa il dettaglio nel Registro incassi")}
          </Link>{" "}
          {tr("per distinguere lordo cliente e netto bancario.")}
        </p>
      )}

      </CorpoDialogOperativo>
      <DialogFooter>
        {/* Mobile: «Annulla» no, c'è la X (resta «Chiudi» quando non c'è altro). */}
        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={segnaPagata.isPending}
          className={fatture.length > 0 ? "max-sm:hidden" : undefined}
        >
          {fatture.length === 0 ? tr("Chiudi") : tr("Annulla")}
        </Button>
        {fatture.length > 0 && (
          <Button
            onClick={registra}
            disabled={segnaPagata.isPending || !dataValida || !importoValido || !quotePronte}
          >
            {segnaPagata.isPending && (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            )}
            {una ? tr("Registra incasso") : tr("Registra {n} incassi", { n: fatture.length })}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

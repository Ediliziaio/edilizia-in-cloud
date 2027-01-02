import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Package, Search, X, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  useOrdiniByFattura,
  useLinkFatturaOrdine,
  useUnlinkFatturaOrdine,
  useSearchOrders,
} from "@/hooks/billing/useFatturaOrdineLink";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatCurrency } from "@/lib/formatters";
import type { EditorState } from "./useEditorState";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTipoVendita } from "@/lib/fatturazione/registroVendite";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<any>;
  disabled?: boolean;
}

export function EditorOrdineSection({ state, disabled }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const fatturaId = state.id;
  const [searchParams] = useSearchParams();
  const autoLinkRef = useRef(false);
  const linkInCorsoRef = useRef<string | null>(null);
  const [linkInCorso, setLinkInCorso] = useState(false);
  const { data: linkedOrdini = [], isLoading, isError } = useOrdiniByFattura(fatturaId);
  const linkMutation = useLinkFatturaOrdine();
  const unlinkMutation = useUnlinkFatturaOrdine();

  const [search, setSearch] = useState("");
  const [popoverOpen, setPopoverOpen] = useState(false);
  const { data: searchResults = [], isPending, isPaused, isError: ricercaFallita } = useSearchOrders(companyId, search);
  const ordiniCollegati = new Set(linkedOrdini.map((link: { ordine_id: string }) => link.ordine_id));
  if (state.ordine_id) ordiniCollegati.add(state.ordine_id);
  // Qui non esiste un editor delle quote: associare l'intero documento a più
  // commesse attribuirebbe l'intero importo a ciascuna di esse.
  const vendita = isTipoVendita(state.tipo);
  const quotaAmbigua = vendita && ordiniCollegati.size > 1 && (
    linkedOrdini.some((link: { importo_associato?: number | null }) => link.importo_associato == null || !Number.isFinite(Number(link.importo_associato)) || Number(link.importo_associato) <= 0) ||
    (!!state.ordine_id && !linkedOrdini.some((link: { ordine_id: string }) => link.ordine_id === state.ordine_id))
  );
  useEffect(() => {
    if (linkInCorsoRef.current && linkedOrdini.some((link: { ordine_id: string }) => link.ordine_id === linkInCorsoRef.current)) {
      linkInCorsoRef.current = null;
      setLinkInCorso(false);
    }
  }, [linkedOrdini]);

  // Auto-link order when created from order CTA
  const ordineLinkParam = searchParams.get("ordine_link");
  useEffect(() => {
    if (ordineLinkParam && fatturaId && companyId && !autoLinkRef.current && !isLoading && !isError) {
      const alreadyLinked = state.ordine_id === ordineLinkParam || linkedOrdini.some((l: any) => l.ordine_id === ordineLinkParam);
      if (!alreadyLinked && !linkInCorsoRef.current && !(vendita && ordiniCollegati.size > 0)) {
        autoLinkRef.current = true;
        linkInCorsoRef.current = ordineLinkParam;
        setLinkInCorso(true);
        linkMutation.mutate({ fatturaId, ordineId: ordineLinkParam, companyId }, { onError: () => { linkInCorsoRef.current = null; setLinkInCorso(false); } });
      }
    }
  }, [ordineLinkParam, fatturaId, companyId, isLoading, isError, linkedOrdini, state.ordine_id, vendita]);

  // Filter out already linked
  const linkedIds = new Set(linkedOrdini.map((l: any) => l.ordine_id));
  if (state.ordine_id) linkedIds.add(state.ordine_id);
  const directOnly = !!state.ordine_id && !linkedOrdini.some((l: { ordine_id: string }) => l.ordine_id === state.ordine_id);
  const filteredResults = searchResults.filter((o) => !linkedIds.has(o.id));

  const handleLink = (ordineId: string) => {
    if (!fatturaId || !companyId || isLoading || isError || linkInCorsoRef.current || (vendita && ordiniCollegati.size > 0)) return;
    linkInCorsoRef.current = ordineId;
    setLinkInCorso(true);
    linkMutation.mutate({ fatturaId, ordineId, companyId }, { onError: () => { linkInCorsoRef.current = null; setLinkInCorso(false); } });
    setPopoverOpen(false);
    setSearch("");
  };

  const handleUnlink = (ordineId: string) => {
    if (!fatturaId) return;
    unlinkMutation.mutate({ fatturaId, ordineId });
  };

  if (!fatturaId) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Package className="h-4 w-4" />
          {t("Ordine collegato")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError && <p role="alert" className="text-sm text-destructive">{t("Non è stato possibile verificare le commesse collegate. Ricarica la pagina prima di aggiungerne una.")}</p>}
        {quotaAmbigua && (
          <p role="alert" className="rounded-md border border-orange-300 bg-orange-50 p-3 text-sm text-orange-800">
            {t("Questa fattura è collegata a più commesse senza una ripartizione completa. Verifica le quote: i totali delle commesse potrebbero essere duplicati.")}
          </p>
        )}
        {directOnly && (
          <div className="rounded-md border bg-muted/30 p-2 text-sm">
            <Link className="inline-flex items-center gap-2 underline" to={`/azienda/ordini/${state.ordine_id}`}>
              <ExternalLink className="h-3.5 w-3.5" />
              {t("Apri la commessa di origine")}
            </Link>
            <p className="mt-1 text-xs text-muted-foreground">{t("Collegamento già presente nel documento.")}</p>
          </div>
        )}
        {/* Linked orders */}
        {linkedOrdini.length > 0 && (
          <div className="space-y-2">
            {linkedOrdini.map((link: any) => {
              const ordine = link.ordine;
              if (!ordine) return null;
              return (
                <div
                  key={link.ordine_id}
                  className="flex items-center justify-between gap-2 p-2 rounded-md border bg-muted/30"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="outline" className="shrink-0 text-xs">
                      {ordine.order_code ?? "—"}
                    </Badge>
                    <span className="text-sm truncate">
                      {ordine.description?.slice(0, 50)}
                    </span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {formatCurrency(ordine.total_amount)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" aria-label={t("Apri la commessa collegata")} className="h-7 w-7" asChild>
                      <Link to={`/azienda/ordini/${ordine.id}`}>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                    {!disabled && (
                      <Button aria-label={t("Scollega la commessa")}
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => handleUnlink(link.ordine_id)}
                        disabled={unlinkMutation.isPending}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add order button */}
        {!disabled && !(vendita && ordiniCollegati.size > 0) && (
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="w-full text-xs" disabled={isLoading || isError || linkInCorso}>
                <Search className="h-3.5 w-3.5 mr-1.5" />
                {linkedOrdini.length === 0 && !directOnly
                  ? t("Collega un ordine")
                  : t("Collega altro ordine")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-2" align="start">
              <Input
                placeholder={t("Cerca per codice o descrizione...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 text-xs mb-2"
                autoFocus
              />
              <div className="max-h-48 overflow-y-auto space-y-1">
                {isPaused ? <p role="status">{t("Ricerca sospesa. Controlla la connessione.")}</p>
                  : ricercaFallita ? <p role="alert">{t("Ricerca delle commesse non disponibile.")}</p>
                  : isPending ? <p role="status">{t("Ricerca in corso…")}</p>
                  : filteredResults.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-3">
                    {search ? t("Nessun ordine trovato") : t("Digita per cercare")}
                  </p>
                )}
                {!isPaused && !ricercaFallita && filteredResults.map((o) => (
                  <button
                    key={o.id}
                    className="w-full text-left p-2 rounded-md hover:bg-accent text-xs space-y-0.5"
                    onClick={() => handleLink(o.id)}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        {o.order_code ?? t("Senza codice")}
                      </span>
                      <span className="text-muted-foreground">
                        {formatCurrency(o.total_amount)}
                      </span>
                    </div>
                    <p className="text-muted-foreground truncate">
                      {o.description?.slice(0, 60)}
                    </p>
                    {o.customer && (
                      <p className="text-muted-foreground">
                        {o.customer.first_name} {o.customer.last_name}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}

        {!disabled && vendita && ordiniCollegati.size > 0 && !quotaAmbigua && (
          <p className="text-xs text-muted-foreground">{t("Per attribuire questa fattura a più commesse serve una ripartizione degli importi; qui puoi collegare una sola commessa.")}</p>
        )}

        {isLoading && linkedOrdini.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("Caricamento...")}</p>
        )}
      </CardContent>
    </Card>
  );
}

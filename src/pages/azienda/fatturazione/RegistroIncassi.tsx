import { VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useState, useMemo } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { useDocumentiFiscali } from "@/hooks/useDocumentiFiscali";
import {
  useMovimentiCassa,
  useCreateMovimento,
  useDeleteMovimento,
} from "@/hooks/useMovimentiCassa";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  CalendarIcon,
  Trash2,
  Loader2,
  Link as LinkIcon,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { METODI_INCASSO, residuoDaIncassare, residuoScaduto } from "@/lib/fatturazione/incassi";
import { giorniDaOggi } from "@/lib/finance/collegamentiFinanza";
import { STATI_REGISTRO_INCASSI, TIPI_PAGABILI, fattureDaIncassare } from "@/lib/fatturazione/fattureIncassabili";
import { useRipartizioneIncasso } from "@/hooks/useRipartizioneIncasso";
import { QuoteDellIncasso } from "@/components/fatturazione/QuoteDellIncasso";
import { useIsMobile } from "@/hooks/use-mobile";
import { BonificoParlanteFields } from "@/components/fatturazione/BonificoParlanteFields";
import {
  importiBonifico,
  validaBonifico,
  nuovoBonificoForm,
} from "@/lib/fatturazione/bonificiParlanti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";

// La stessa lista di «Segna pagata»: lib/fatturazione/incassi.ts.
const METODI = METODI_INCASSO;

type RegistroIncassiProps = {
  embedded?: boolean;
};

export default function RegistroIncassi({
  embedded = false,
}: RegistroIncassiProps = {}) {
  const t = useT();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  // Telefono: 40 righe per elenco, poi «Mostra altri». Con tutti i movimenti in pagina il
  // registro era alto 36.000px (collaudo 23/11/2026).
  const [quanteTelefono, setQuanteTelefono] = useState(40);
  const [tab, setTab] = useState("incassi");
  const [sheetOpen, setSheetOpen] = useState(false);

  // Filters
  const now = new Date();
  const monthStart = format(startOfMonth(now), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(now), "yyyy-MM-dd");

  const { data: movimenti, isLoading: movLoading, isError: movErrore, refetch: rileggiMovimenti } = useMovimentiCassa();
  // L'elenco si ferma ai più recenti; il totale del mese legge tutto il mese.
  const { data: movimentiMese, isError: meseErrore, refetch: rileggiMese } = useMovimentiCassa({ data_da: monthStart, data_a: monthEnd, tipo: "incasso", tutti: true });
  const createMovimento = useCreateMovimento();
  const deleteMovimento = useDeleteMovimento();

  // Le fatture con qualcosa da incassare: si scelgono qui, fanno i totali e l'elenco «Fatture da incassare».
  const { data: invoicesData, isError: fattureErrore, refetch: rileggiFatture } = useDocumentiFiscali({
    tipo: TIPI_PAGABILI,
    stato: STATI_REGISTRO_INCASSI,
    perPage: 1000, // KPI/selezione su TUTTI gli aperti, non solo i primi 50 (default paginazione)
  });
  // Quanto hanno già stornato le note di credito non si incassa.
  const { data: noteData, isError: noteErrore, refetch: rileggiNote } = useDocumentiFiscali({ tipo: "nota_credito", emessi: true, perPage: 1000 });
  const unpaidInvoices = useMemo(
    () => fattureDaIncassare(invoicesData?.documenti ?? [], noteData?.documenti ?? []),
    [invoicesData?.documenti, noteData?.documenti],
  );

  // KPIs
  const kpis = useMemo(() => {
    const incassatoMese = (movimentiMese ?? [])
      .reduce((sum, m) => sum + Number(m.importo_netto_banca ?? m.importo), 0);
    const daIncassare = unpaidInvoices.reduce((sum, d) => sum + residuoDaIncassare(d), 0);
    const scaduto = unpaidInvoices.reduce((sum, d) => sum + residuoScaduto(d), 0);
    const nonScaduto = daIncassare - scaduto;
    return { incassatoMese, daIncassare, scaduto, saldo: nonScaduto };
  }, [movimentiMese, unpaidInvoices]);
  // Una lettura fallita non è «zero»: il numero resta vuoto e si può riprovare.
  const residuiIgnoti = fattureErrore || noteErrore;
  const letturaFallita = movErrore || meseErrore || residuiIgnoti;
  const riprova = () => { void rileggiMovimenti(); void rileggiMese(); void rileggiFatture(); void rileggiNote(); };
  const incassatoMese = meseErrore ? "—" : formatCurrency(kpis.incassatoMese);
  const daFatture = (v: number) => (residuiIgnoti ? "—" : formatCurrency(v));

  // Form state
  const [formDocId, setFormDocId] = useState("");
  const [formImporto, setFormImporto] = useState("");
  const [formMetodo, setFormMetodo] = useState("bonifico");
  const [formData, setFormData] = useState<Date>(new Date());
  const [formRiferimento, setFormRiferimento] = useState("");
  const [formNote, setFormNote] = useState("");
  const [bonifico, setBonifico] = useState(nuovoBonificoForm);
  const importo = numeroScritto(formImporto);
  const parlante = formMetodo === "bonifico_parlante";
  const resetConferma = () => setBonifico((b) => ({ ...b, confermato: false }));
  const bonificoError = parlante
    ? validaBonifico({
        ...bonifico,
        ...importiBonifico(bonifico),
        lordo: importo ?? NaN,
        data: format(formData, "yyyy-MM-dd"),
        riferimento: formRiferimento,
      })
    : null;

  const selectedInvoice = unpaidInvoices.find((d) => d.id === formDocId);
  const maxImporto = selectedInvoice ? residuoDaIncassare(selectedInvoice) : 0;
  const ripartizione = useRipartizioneIncasso(formDocId, Math.round((importo || 0) * 100));

  const handleSelectInvoice = (id: string) => {
    setFormDocId(id);
    ripartizione.setImporti({});
    resetConferma();
    const inv = unpaidInvoices.find((d) => d.id === id);
    if (inv)
      setFormImporto(residuoDaIncassare(inv).toFixed(2).replace(".", ","));
  };

  const handleSubmit = () => {
    if (!formDocId || !formImporto) {
      toast.error(t("Seleziona una fattura e inserisci l'importo"));
      return;
    }
    // Vuoto, zero o un testo che non si legge.
    if (!importo) {
      toast.error(t("Inserisci un importo valido maggiore di zero"));
      return;
    }
    if (selectedInvoice && importo > maxImporto + 0.005) {
      toast.error(t("L'importo supera il residuo della fattura"), {
        description: t("Residuo disponibile: {maxImporto}", { maxImporto: formatCurrency(maxImporto) }),
      });
      return;
    }
    if (bonificoError) {
      toast.error(bonificoError);
      return;
    }
    createMovimento.mutate(
      {
        documento_id: formDocId,
        importo,
        metodo: formMetodo,
        data_movimento: format(formData, "yyyy-MM-dd"),
        riferimento: formRiferimento || undefined,
        note: formNote || undefined,
        bonifico: parlante
          ? {
              ...bonifico,
              ...importiBonifico(bonifico),
            }
          : undefined,
        quote: ripartizione.quote,
      },
      {
        onSuccess: () => {
          setSheetOpen(false);
          setFormDocId("");
          setFormImporto("");
          setFormRiferimento("");
          setFormNote("");
          setBonifico(nuovoBonificoForm());
          ripartizione.setImporti({});
        },
      },
    );
  };

  // Scadenzario
  const scadenzario = useMemo(() => {
    return unpaidInvoices
      .filter((d) => d.data_scadenza)
      .sort((a, b) =>
        (a.data_scadenza ?? "").localeCompare(b.data_scadenza ?? ""),
      )
      .map((d) => {
        const diff = giorniDaOggi(d.data_scadenza!);
        let urgency: "scaduta" | "oggi" | "settimana" | "futuro" = "futuro";
        if (diff < 0) urgency = "scaduta";
        else if (diff === 0) urgency = "oggi";
        else if (diff <= 7) urgency = "settimana";
        return { ...d, diff, urgency };
      });
  }, [unpaidInvoices]);

  const urgencyStyles = {
    scaduta: "bg-red-50 dark:bg-red-500/10",
    oggi: "bg-amber-50 dark:bg-amber-500/10",
    settimana: "bg-yellow-50 dark:bg-yellow-500/10",
    futuro: "bg-muted/30",
  };

  const contenuto = (
    <>
          <AccantoPagina>
            <VisteElenco
              label={t("Registro incassi")}
              valore={tab}
              onCambia={setTab}
              comeSchede
              viste={[{ id: "incassi", nome: t("Incassi") }, { id: "scadenzario", nome: t("Fatture da incassare") }]}
            />
          </AccantoPagina>
          <ComandiPagina nuovo={{ etichetta: t("Registra Incasso"), breve: t("Registra"), onClick: () => setSheetOpen(true) }} />
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            {/* Mobile: pannello dal basso, campi brevi affiancati, via le note. */}
            <SheetContent
              side={isMobile ? "bottom" : "right"}
              className={cn(
                "w-full overflow-y-auto sm:w-[480px]",
                isMobile &&
                  "max-h-[90dvh] overflow-y-auto rounded-t-2xl px-4 pb-6",
              )}
            >
              <SheetHeader className="max-sm:text-left">
                <SheetTitle className="max-sm:text-base">
                  {t("Registra Incasso")}
                </SheetTitle>
              </SheetHeader>
              <div className="space-y-4 mt-6 max-sm:mt-3 max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:gap-y-3 max-sm:space-y-0">
                <div className="max-sm:col-span-2">
                  <Label className="text-sm">{t("Fattura")}</Label>
                  <Select value={formDocId} onValueChange={handleSelectInvoice}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("Seleziona fattura...")} />
                    </SelectTrigger>
                    <SelectContent>
                      {unpaidInvoices.map((inv) => (
                        <SelectItem key={inv.id} value={inv.id}>
                          {inv.numero} — {nomeCliente(inv.cliente_snapshot as never)}{" "}
                          —{" "}
                          {formatCurrency(residuoDaIncassare(inv))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="incasso-importo" className="text-sm">
                    {parlante ? t("Lordo pagato dal cliente €") : t("Importo €")}
                  </Label>
                  <CampoNumeroIT
                    id="incasso-importo"
                    testo={formImporto}
                    onTesto={(testo) => {
                      setFormImporto(testo);
                      resetConferma();
                    }}
                  />
                  {importo !== null && importo < maxImporto && (
                    <p className="text-xs text-amber-600 mt-1 max-sm:text-[11px]">
                      <span className="max-sm:hidden">
                        {t("Incasso parziale — residuo:")}{" "}
                      </span>
                      <span className="sm:hidden">{t("Residuo")} </span>
                      {formatCurrency(maxImporto - importo)}
                    </p>
                  )}
                </div>

                <div>
                  <Label className="text-sm">{t("Data incasso")}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full justify-start text-left font-normal",
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {format(formData, "dd/MM/yyyy")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={formData}
                        onSelect={(d) => {
                          if (d) {
                            setFormData(d);
                            resetConferma();
                          }
                        }}
                        className="p-3 pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                <div>
                  <Label className="text-sm">{t("Metodo")}</Label>
                  <Select
                    value={formMetodo}
                    onValueChange={(value) => {
                      setFormMetodo(value);
                      resetConferma();
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {METODI.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                      <SelectItem value="bonifico_parlante">
                        {t("Bonifico parlante (con ritenuta)")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-sm">
                    <span className="max-sm:hidden">
                      {t("Riferimento (CRO, n. assegno...)")}
                    </span>
                    <span className="sm:hidden">{t("Riferimento")}</span>
                  </Label>
                  <Input
                    value={formRiferimento}
                    onChange={(e) => {
                      setFormRiferimento(e.target.value);
                      resetConferma();
                    }}
                  />
                </div>

                {selectedInvoice && (
                  <div className="space-y-2 empty:hidden max-sm:col-span-2">
                    <QuoteDellIncasso ripartizione={ripartizione} />
                  </div>
                )}

                {parlante && (
                  <BonificoParlanteFields
                    lordo={importo || 0}
                    data={format(formData, "yyyy-MM-dd")}
                    riferimento={formRiferimento}
                    value={bonifico}
                    onChange={setBonifico}
                  />
                )}

                <div className="max-sm:hidden">
                  <Label className="text-sm">{t("Note")}</Label>
                  <Input
                    value={formNote}
                    onChange={(e) => setFormNote(e.target.value)}
                  />
                </div>

                <Button
                  className="w-full max-sm:col-span-2"
                  onClick={handleSubmit}
                  disabled={
                    createMovimento.isPending || !formDocId || !!bonificoError || !ripartizione.pronta
                  }
                >
                  {createMovimento.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  )}
                  {t("Registra Incasso")}
                </Button>
              </div>
            </SheetContent>
          </Sheet>

      {letturaFallita && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          <span>{t("Non riesco a leggere tutti i dati: i numeri che mancano non sono zero.")}</span>
          <Button size="sm" variant="outline" onClick={riprova}>{t("Riprova")}</Button>
        </div>
      )}

      {isMobile ? (
        // Da telefono due numeri: incassato del mese e scaduto.
        <KpiMobili voci={[
          { label: t("Incassato mese"), valore: incassatoMese, tono: "text-[color:var(--blu)]" },
          { label: t("Scaduto"), valore: daFatture(kpis.scaduto), tono: kpis.scaduto > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]", onClick: () => setTab("scadenzario") },
        ]} />
      ) : (
        <OperationalSummary label={t("Registro incassi")} title={t("Riepilogo")} icon={Wallet}>
          <OperationalSummaryMetric label={t("Incassato mese")} value={incassatoMese} hint={t("netto di ritenute e commissioni registrate")} tone="blue" />
          <OperationalSummaryMetric label={t("Da incassare")} value={daFatture(kpis.daIncassare)} hint={t("fatture aperte")} tone="blue" onClick={() => setTab("scadenzario")} />
          <OperationalSummaryMetric label={t("Scaduto")} value={daFatture(kpis.scaduto)} hint={t("da sollecitare")} tone="orange" onClick={() => setTab("scadenzario")} />
          <OperationalSummaryMetric label={t("Non scaduto")} value={daFatture(kpis.saldo)} hint={t("ancora nei termini")} tone="blue" />
        </OperationalSummary>
      )}

      {tab === "incassi" && <div>
          {/* Mobile: un incasso per riga (importo, metodo e riferimento, data),
              senza tabella a sette colonne e senza cestino. */}
          {!movLoading && (
            <div className="elenco-telefono divide-y divide-border overflow-hidden rounded-lg border bg-card sm:hidden">
              {(movimenti ?? []).slice(0, quanteTelefono).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!m.documento_id}
                  onClick={() =>
                    m.documento_id &&
                    navigate(`/azienda/documenti/${m.documento_id}/dettaglio`)
                  }
                  className="tap-compact flex w-full items-center gap-2.5 px-3 py-2.5 text-left active:bg-muted disabled:opacity-100"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold capitalize leading-tight">
                      {m.metodo ?? t("Incasso")}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">
                      {formatDateIt(m.data_movimento)}
                      {m.riferimento ? ` · ${m.riferimento}` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 text-right text-[13px] font-semibold tabular-nums">
                    {formatCurrency(Number(m.importo_netto_banca ?? m.importo))}
                    {m.importo_netto_banca != null && (
                      <span className="block text-[11px] font-normal">{t("Lordo saldato {importo}", { importo: formatCurrency(m.importo) })}</span>
                    )}
                  </span>
                </button>
              ))}
              {(movimenti ?? []).length === 0 && (
                <p className="px-3 py-3 text-center text-xs text-muted-foreground">
                  {t("Nessun incasso registrato")}
                </p>
              )}
              {(movimenti?.length ?? 0) > quanteTelefono && (
                <button type="button" onClick={() => setQuanteTelefono((n) => n + 40)} className="w-full px-3 py-2.5 text-sm font-medium text-primary">
                  Mostra altri ({(movimenti?.length ?? 0) - quanteTelefono})
                </button>
              )}
            </div>
          )}
          {movLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Card className="max-sm:hidden">
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="p-3 text-left font-medium">{t("Data")}</th>
                      <th className="p-3 text-left font-medium">{t("Fattura")}</th>
                      <th className="p-3 text-right font-medium">{t("Importo")}</th>
                      <th className="p-3 text-left font-medium">{t("Metodo")}</th>
                      <th className="p-3 text-left font-medium">{t("Riferimento")}</th>
                      <th className="p-3 text-left font-medium">{t("Note")}</th>
                      <th className="p-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(movimenti ?? []).map((m) => (
                      <tr key={m.id} className="border-b hover:bg-muted/30">
                        <td className="p-3 whitespace-nowrap">
                          {formatDateIt(m.data_movimento)}
                        </td>
                        <td className="p-3">
                          {m.documento_id ? (
                            <Button
                              variant="link"
                              size="sm"
                              className="p-0 h-auto"
                              onClick={() =>
                                navigate(
                                  `/azienda/documenti/${m.documento_id}/dettaglio`,
                                )
                              }
                            >
                              <LinkIcon className="h-3 w-3 mr-1" />
                              {t("Vedi fattura")}
                            </Button>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="p-3 text-right font-mono">
                          {formatCurrency(
                            Number(m.importo_netto_banca ?? m.importo),
                          )}
                          {m.importo_netto_banca != null && (
                            <p className="text-xs text-muted-foreground">{t("Lordo saldato {importo}", { importo: formatCurrency(m.importo) })}</p>
                          )}
                        </td>
                        <td className="p-3 capitalize">{m.metodo ?? "—"}</td>
                        <td className="p-3">{m.riferimento ?? "—"}</td>
                        <td className="p-3 text-muted-foreground">
                          {m.note ?? "—"}
                        </td>
                        <td className="p-3">
                          {m.importo_netto_banca != null ? (
                            <Button
                              variant="link"
                              size="sm"
                              onClick={() =>
                                navigate(
                                  "/azienda/documenti?tab=fiscalita&sezione=contabilita&vista=ritenute_bancarie",
                                )
                              }
                            >
                              {t("Gestisci ritenuta")}
                            </Button>
                          ) : (
                            <Button
                              aria-label={t("Elimina movimento")}
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => {
                                if (confirm(t("Eliminare questo movimento?"))) {
                                  deleteMovimento.mutate(m.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {(movimenti ?? []).length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="p-8 text-center text-muted-foreground"
                        >
                          {t("Nessun incasso registrato")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
      </div>}

      {tab === "scadenzario" && <div>
          {/* Mobile: righe da ~52px, testo 13/11px, giorni al posto del badge. */}
          <div className="space-y-2 max-sm:space-y-1">
            {scadenzario.length === 0 && !residuiIgnoti && (
              <div className="text-center py-12 text-muted-foreground max-sm:py-4 max-sm:text-xs">
                {t("Nessuna scadenza aperta")}
              </div>
            )}
            {(isMobile ? scadenzario.slice(0, quanteTelefono) : scadenzario).map((d) => (
              <div
                key={d.id}
                className={cn(
                  "flex items-center justify-between p-3 rounded-md cursor-pointer max-sm:gap-2 max-sm:px-3 max-sm:py-2",
                  urgencyStyles[d.urgency],
                )}
                onClick={() => navigate(`/azienda/documenti/${d.id}/dettaglio`)}
              >
                <div className="flex items-center gap-4 max-sm:min-w-0">
                  <div className="max-sm:min-w-0">
                    <p className="font-medium text-sm max-sm:truncate max-sm:text-[13px] max-sm:leading-tight">
                      {nomeCliente(d.cliente_snapshot as never)}
                    </p>
                    <p className="text-xs text-muted-foreground max-sm:text-[11px]">
                      N° {d.numero}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-6 text-sm max-sm:shrink-0 max-sm:gap-2">
                  <div className="text-right">
                    <p className="font-mono max-sm:font-sans max-sm:text-[13px] max-sm:font-semibold max-sm:leading-tight">
                      {formatCurrency(residuoDaIncassare(d))}
                    </p>
                    <p className="text-xs text-muted-foreground max-sm:text-[11px]">{t("Scad. {data_scadenza}", { data_scadenza: formatDateIt(d.data_scadenza) })}</p>
                  </div>
                  <Badge
                    className="max-sm:hidden"
                    variant={
                      d.urgency === "scaduta"
                        ? "destructive"
                        : d.urgency === "oggi"
                          ? "outline"
                          : "secondary"
                    }
                  >
                    {d.urgency === "scaduta"
                      ? t("{valore} gg fa", { valore: Math.abs(d.diff) })
                      : d.urgency === "oggi"
                        ? t("Oggi")
                        : t("tra {diff} gg", { diff: String(d.diff ?? "") })}
                  </Badge>
                </div>
              </div>
            ))}
            {isMobile && scadenzario.length > quanteTelefono && (
              <button type="button" onClick={() => setQuanteTelefono((n) => n + 40)} className="w-full rounded-lg border bg-card px-3 py-2.5 text-sm font-medium text-primary">
                Mostra altre ({scadenzario.length - quanteTelefono})
              </button>
            )}
          </div>
      </div>}
    </>
  );
  return embedded ? contenuto : <PaginaAzienda titolo={t("Registro incassi")} icona={Wallet}>{contenuto}</PaginaAzienda>;
}

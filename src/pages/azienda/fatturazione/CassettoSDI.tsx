import { ElencoTelefono, RigaElenco, note } from "@/components/shared/ElencoTelefono";
import { originaleSdi } from "@/lib/fatturazione/scaricaXml";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { createTimeoutSignal, withClientTimeout } from "@/lib/query-timeout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Archive, Download, RefreshCw, ExternalLink, FileText, Search, Eye, AlertTriangle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { puoReinviare, isInvioInCorso, faseSdi, type FaseSdi } from "@/lib/fatturazione/sdiCassetto";
import { FaseSdiBadge } from "@/components/fatturazione/FaseSdiBadge";
import { fatturaXmlTabellareHtml } from "@/lib/fatturazione/fatturaXmlTabellare";
import { scaricaFileOriginale } from "@/lib/fatturazione/originaleEmessaImportata";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";
const SDI_QUERY_TIMEOUT_MS = 12_000;

/** Indenta XML grezzo per visualizzazione leggibile */
function formatXml(xml: string): string {
  try {
    let formatted = "";
    let indent = 0;
    const lines = xml.replace(/>\s*</g, ">\n<").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith("</")) {
        indent = Math.max(0, indent - 1);
      }
      formatted += "  ".repeat(indent) + trimmed + "\n";
      if (!trimmed.startsWith("</") && !trimmed.endsWith("/>") && !trimmed.startsWith("<?") && trimmed.includes("<") && !trimmed.includes("</")) {
        indent++;
      }
    }
    return formatted.trim();
  } catch {
    return xml;
  }
}

// I filtri seguono le fasi di faseSdi (lib/fatturazione/sdiCassetto.ts), le
// stesse dell'elenco documenti e dell'editor (24/09/2026).
const FILTRI_FASE: Record<string, FaseSdi[]> = {
  in_elaborazione: ["in_elaborazione", "invio_in_corso"],
  inviate: ["inviata", "accettata"],
  scartate: ["scartata"],
  rifiutate: ["rifiutata_ente"],
  manuali: ["manuale"],
};

type CassettoSDIProps = {
  embedded?: boolean;
};

export default function CassettoSDI({ embedded = false }: CassettoSDIProps = {}) {
  const t = useT();
  const isMobile = useIsMobile();
  const companyId = useEffectiveCompanyId();
  const currentYear = new Date().getFullYear();
  const [anno, setAnno] = useState(currentYear);
  const [searchQuery, setSearchQuery] = useState("");
  const [statoFilter, setStatoFilter] = useState("all");
  const [xmlPreviewOpen, setXmlPreviewOpen] = useState(false);
  const [xmlPreviewContent, setXmlPreviewContent] = useState<{ numero: string; xml: string; file: Blob; nome: string; html: string | null } | null>(null);
  const navigate = useNavigate();

  const { data: documenti = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["cassetto-sdi", companyId, anno],
    enabled: !!companyId,
    queryFn: async () => {
      const timeout = createTimeoutSignal(SDI_QUERY_TIMEOUT_MS);
      // Filtro anno: usa .eq("anno") come primario + fallback su data_emissione per
      // documenti in cui anno non è stato popolato correttamente all'insert (P1-05)
      try {
        const query = supabase
          .from("documenti_fiscali" as never)
          .select("id, numero, tipo, data_emissione, cliente_snapshot, totale_documento, totale_da_pagare, stato, trasmissione, sdi_id_trasmissione, sdi_stato, sdi_notifica_tipo, sdi_errori, sdi_file_xml_url, sdi_ricevuta_url, sdi_data_consegna")
          .eq("company_id", companyId!)
          .is("deleted_at", null)
          .or(`anno.eq.${anno},and(anno.is.null,data_emissione.gte.${anno}-01-01,data_emissione.lte.${anno}-12-31)`)
          // Il cassetto raccoglie ciò che è andato allo SDI. Filtrare per `stato`
          // faceva sparire le fatture trasmesse e poi incassate (lo stato diventa
          // "pagata"): si guarda l'id di trasmissione, che non cambia più.
          .or(
            "sdi_id_trasmissione.not.is.null,sdi_stato.not.is.null," +
              "stato.in.(in_invio,inviata_sdi,consegnata,accettata,rifiutata)",
          )
          .order("data_emissione", { ascending: false })
          .abortSignal(timeout.signal);

        const { data, error } = await withClientTimeout(query, "Cassetto SDI", SDI_QUERY_TIMEOUT_MS);

        if (error) throw error;
        return data as any[];
      } finally {
        timeout.dispose();
      }
    },
    retry: 0,
  });

  const kpi = useMemo(() => {
    const trasmesse = documenti.length;
    const fasi = documenti.map((d) => faseSdi(d)?.fase);
    const consegnate = fasi.filter((f) => f === "inviata" || f === "accettata").length;
    const scartate = fasi.filter((f) => f === "scartata" || f === "rifiutata_ente").length;
    const inAttesa = fasi.filter((f) => f === "in_elaborazione" || f === "invio_in_corso").length;
    return { trasmesse, consegnate, scartate, inAttesa };
  }, [documenti]);

  const filtered = useMemo(() => {
    let result = documenti;
    if (statoFilter !== "all") {
      const fasi = FILTRI_FASE[statoFilter] ?? [];
      result = result.filter((d) => {
        const f = faseSdi(d)?.fase;
        return !!f && fasi.includes(f);
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(d =>
        d.numero?.toLowerCase().includes(q) ||
        nomeCliente(d.cliente_snapshot as never).toLowerCase().includes(q) ||
        d.sdi_id_trasmissione?.toLowerCase().includes(q)
      );
    }
    return result;
  }, [documenti, statoFilter, searchQuery]);

  const handleDownloadRicevuta = async (xmlUrl: string | null) => {
    if (!xmlUrl) return;
    try {
      const { data } = await supabase.storage.from("fatture-xml").download(xmlUrl);
      if (data) {
        const url = URL.createObjectURL(data);
        const a = document.createElement("a");
        a.href = url;
        a.download = xmlUrl.split("/").pop() || "fattura.xml";
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      toast.error(t("Errore nel download XML"));
    }
  };

  const handleDownloadXml = async (id: string) => {
    if (!companyId) return;
    try {
      const { file, nome } = await originaleSdi(id, companyId);
      scaricaFileOriginale(file, nome);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const handlePreviewXml = async (id: string, numero: string) => {
    if (!companyId) return;
    try {
      const { file: data, nome } = await originaleSdi(id, companyId);
      if (/\.p7m$/i.test(nome)) return toast.info(t("File firmato. Scarica l’originale P7M."));
      const xml = await data.text();
      let html: string | null = null;
      try {
        html = fatturaXmlTabellareHtml(xml, { direzione: 'emessa', dentroIframe: true }).html;
      } catch {
        // L'originale si può ancora consultare anche se il formato non è rappresentabile.
      }
      setXmlPreviewContent({ numero, xml, file: data, nome, html });
      setXmlPreviewOpen(true);
    } catch {
      toast.error(t("Errore nel caricamento XML"));
    }
  };

  const filtra = (stato: string) => setStatoFilter((s) => (s === stato ? "all" : stato));
  const contenuto = (
    <>
      <OperationalSummary
        compatto fascia label={t("Cassetto SDI")} title={t("Riepilogo")} icon={FileText}
        destra={(
          <Select value={String(anno)} onValueChange={(v) => setAnno(Number(v))}>
            <SelectTrigger aria-label={t("Anno")} className="h-8 w-auto gap-1 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[currentYear, currentYear - 1, currentYear - 2].map(y => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      >
        <OperationalSummaryMetric label={t("Trasmesse")} value={kpi.trasmesse} hint={t("documenti inviati")} tone="blue" active={statoFilter === "all"} onClick={() => setStatoFilter("all")} />
        <OperationalSummaryMetric label={t("Consegnate")} value={kpi.consegnate} hint={t("ricevute RC")} tone="blue" active={statoFilter === "inviate"} onClick={() => filtra("inviate")} />
        <OperationalSummaryMetric label={t("Scartate")} value={kpi.scartate} hint={t("da correggere")} tone="orange" active={statoFilter === "scartate"} onClick={() => filtra("scartate")} />
        <OperationalSummaryMetric label={t("In attesa")} value={kpi.inAttesa} hint={t("in lavorazione SDI")} tone="blue" active={statoFilter === "in_elaborazione"} onClick={() => filtra("in_elaborazione")} />
      </OperationalSummary>

      <BarraElenco label={t("Ricerca documenti")}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("Cerca per numero, cliente, ID SDI...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Select value={statoFilter} onValueChange={setStatoFilter}>
          <SelectTrigger aria-label={t("Stato SDI")} className={TENDINA_STATO_BARRA}>
            <SelectValue placeholder={t("Stato SDI")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
            <SelectItem value="in_elaborazione">{t("In elaborazione")}</SelectItem>
            <SelectItem value="inviate">{t("Inviate")}</SelectItem>
            <SelectItem value="scartate">{t("Scartate")}</SelectItem>
            <SelectItem value="rifiutate">{t("Rifiutate dall'ente")}</SelectItem>
            <SelectItem value="manuali">{t("XML da caricare")}</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isMobile && !isLoading && !isError && filtered.length > 0 ? (
            <ElencoTelefono etichetta={t("Cassetto SDI")}>
              {filtered.map((doc) => (
                <RigaElenco key={doc.id} titolo={nomeCliente(doc.cliente_snapshot as never) || "—"}
                  nota={note(doc.numero, formatDateShort(doc.data_emissione), doc.sdi_notifica_tipo)}
                  altraNota={doc.sdi_id_trasmissione && `${t("ID Trasmissione")} ${doc.sdi_id_trasmissione}`}
                  valore={formatCurrency(doc.totale_documento)}
                  stato={<FaseSdiBadge doc={doc} />}
                  {...(puoReinviare(doc) && !isInvioInCorso(doc)
                    ? { onApri: () => navigate(`/azienda/documenti/${doc.id}`), etichetta: `${t("Correggi e rimanda")}: ${doc.numero}` }
                    : doc.sdi_file_xml_url || doc.sdi_id_trasmissione ? { onApri: () => void handlePreviewXml(doc.id, doc.numero), etichetta: `${t("Visualizza XML")}: ${doc.numero}` } : {})} />
              ))}
            </ElencoTelefono>
          ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Numero")}</TableHead>
                  <TableHead>{t("Data")}</TableHead>
                  <TableHead>{t("Cliente")}</TableHead>
                  <TableHead className="text-right">{t("Importo")}</TableHead>
                  <TableHead>{t("ID Trasmissione")}</TableHead>
                  <TableHead>{t("Stato SDI")}</TableHead>
                  <TableHead>{t("Notifica")}</TableHead>
                  <TableHead className="text-right">{t("Azioni")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">{t("Caricamento...")}</TableCell>
                  </TableRow>
                ) : isError ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10">
                      <div className="flex flex-col items-center justify-center gap-3 text-center">
                        <AlertTriangle className="h-6 w-6 text-amber-500" />
                        <div>
                          <p className="text-sm font-medium text-slate-900">{t("Errore nel caricamento del Cassetto SDI")}</p>
                          <p className="text-xs text-muted-foreground">{t("Riprova senza ricaricare tutta la pagina.")}</p>
                        </div>
                        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
                          {isFetching ? (
                            <>
                              <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              {t("Riprovo...")}
                            </>
                          ) : t("Riprova")}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">{t("Nessun documento trasmesso")}</TableCell>
                  </TableRow>
                ) : (
                  filtered.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell className="font-mono font-medium">{doc.numero}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDateShort(doc.data_emissione)}</TableCell>
                      <TableCell>{nomeCliente(doc.cliente_snapshot as never) || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(doc.totale_documento)}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{doc.sdi_id_trasmissione || "—"}</TableCell>
                      <TableCell><FaseSdiBadge doc={doc} /></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{doc.sdi_notifica_tipo || "—"}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {(doc.sdi_file_xml_url || doc.sdi_id_trasmissione) && (
                            <>
                              <Button
                                variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7"
                                title={t("Visualizza XML")} aria-label={t("Visualizza XML")}
                                onClick={() => handlePreviewXml(doc.id, doc.numero)}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              {/* «Visualizza XML» qui sopra resta: si può leggere
                                  il documento anche da telefono, solo non scaricarlo. */}
                              {!isMobile && (
                                <Button
                                  variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7"
                                  title={t("Scarica XML")} aria-label={t("Scarica XML")}
                                  onClick={() => handleDownloadXml(doc.id)}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </>
                          )}
                          {!isMobile && doc.sdi_ricevuta_url && (
                            <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" title={t("Scarica ricevuta")} aria-label={t("Scarica ricevuta")} onClick={() => handleDownloadRicevuta(doc.sdi_ricevuta_url)}>
                              <FileText className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {isInvioInCorso(doc) ? (
                            <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" title={t("Invio in corso")} aria-label={t("Invio in corso")} disabled>
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            </Button>
                          ) : puoReinviare(doc) ? (
                            // Rimandare lo stesso XML riporterebbe lo stesso scarto: si
                            // corregge nell'editor, che poi la rimanda (24/09/2026).
                            <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" title={t("Correggi e rimanda")} aria-label={t("Correggi e rimanda")} onClick={() => navigate(`/azienda/documenti/${doc.id}`)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          )}
        </CardContent>
      </Card>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{t("Portali Agenzia delle Entrate")}</span>
        <a href="https://ivaservizi.agenziaentrate.gov.it/portale/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> {t("Fatture e Corrispettivi")}
        </a>
        <a href="https://cassettofiscale.agenziaentrate.gov.it/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> {t("Cassetto Fiscale")}
        </a>
        <span>{t("Accesso con SPID, CIE o CNS")}</span>
      </p>

      <Dialog open={xmlPreviewOpen} onOpenChange={open => {
        setXmlPreviewOpen(open);
        if (!open) setXmlPreviewContent(null);
      }}>
        <DialogContent className="max-w-5xl h-[90dvh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              {t("XML Fattura Elettronica — {numero}", { numero: String(xmlPreviewContent?.numero ?? "") })}
            </DialogTitle>
            <DialogDescription className="sr-only">{t("Dati della fattura elettronica letti dal file originale archiviato.")}</DialogDescription>
          </DialogHeader>
          {xmlPreviewContent?.html && <iframe title={t("Vista leggibile della fattura XML")} srcDoc={xmlPreviewContent.html}
            sandbox="" className="w-full flex-1 min-h-28 rounded border bg-white" />}
          {xmlPreviewContent && <details className="shrink-0 rounded border bg-muted/30" open={!xmlPreviewContent.html || undefined}>
            <summary className="cursor-pointer p-2 text-sm">{t("Sorgente XML")}</summary>
            <ScrollArea className="h-[24dvh]">
              <pre className="p-3 text-xs font-mono whitespace-pre-wrap break-all">{formatXml(xmlPreviewContent.xml)}</pre>
            </ScrollArea>
          </details>}
          {!isMobile && (
          <div className="flex justify-end pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (!xmlPreviewContent) return;
                scaricaFileOriginale(xmlPreviewContent.file, xmlPreviewContent.nome);
              }}
            >
              <Download className="h-3.5 w-3.5 mr-1" /> {t("Scarica XML")}
            </Button>
          </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
  return embedded ? contenuto : <PaginaAzienda titolo={t("Cassetto SDI")} icona={Archive}>{contenuto}</PaginaAzienda>;
}

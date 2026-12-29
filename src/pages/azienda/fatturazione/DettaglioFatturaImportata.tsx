import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { StatoSaldoDocumento } from "@/components/fatturazione/StatoSaldoDocumento";
import { proiezioneSaldoDocumento, importataSaldoDaVerificare } from "@/lib/fatturazione/saldoDocumento";
import { useIdDocumento, useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CreditCard, Download, ExternalLink, FileCode, FileWarning, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { pagamentoDaMostrare } from "@/lib/fatturazione/pagamentoFatturaRicevuta";
import { leggiOriginaleEmessa, scaricaFileOriginale } from "@/lib/fatturazione/originaleEmessaImportata";
import { creaNotaCreditoDaImportata } from "@/lib/fatturazione/notaCreditoImportata";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { PreviewFattura } from "@/components/fatturazione/PreviewFattura";
import { EmessaImportataDettaglio } from "@/components/fatturazione/EmessaImportataDettaglio";
import { CollegaNotaEmessaDialog } from "@/components/fatturazione/CollegaNotaEmessaDialog";
import { CollegamentiEmessaImportata } from "@/components/fatturazione/CollegamentiEmessaImportata";
import { PROVIDER_LABELS, SegnaPagataImportataDialog, importataPagabile, ncImportataDisponibile, residuoImportata } from "@/components/fatturazione/GestionaleEsterno";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { RiportaDaIncassareDialog, siRiportaDaIncassare } from "@/components/fatturazione/RiportaDaIncassare";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { IncassiFatturaImportata } from "@/components/fatturazione/IncassiFattura";
import { AzioniInvioImportata } from "@/components/fatturazione/AzioniInvioImportata";
import { NoteInterneFattura } from "@/components/fatturazione/NoteInterneFattura";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { DocumentoFiscale, RigaDocumento, RiepilogoIVA, TipoDocumento } from "@/types/fatturazione";
import type { EditorState } from "./editor/useEditorState";
import { useBillingAuthorization } from "@/hooks/useBillingAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";

/**
 * Il dettaglio di una fattura emessa con un altro programma e importata. Stessa
 * impaginazione del dettaglio nativo (titolo, azioni in fila, anteprima del foglio,
 * informazioni e pagamenti sotto), ma in sola lettura per il documento in sé: niente
 * modifica, duplica o invio allo SDI — li fa il gestionale da cui la fattura arriva.
 * Una Nota di Credito su di essa si può invece creare qui (09/12/2026): nasce nativa
 * in `documenti_fiscali`, con numero e invio SDI propri — vedi notaCreditoImportata.ts.
 */

const TIPO_LABELS: Partial<Record<TipoDocumento, string>> = {
  fattura: "Fattura", nota_credito: "Nota di credito", nota_debito: "Nota di debito", proforma: "Proforma",
};

interface RigaImportata {
  id: string; description: string; quantity: number; unit: string | null; unit_price: number;
  discount_percent: number | null; tax_rate: number; tax_nature: string | null;
  line_net: number; line_tax: number; line_gross: number; product_code: string | null; sort_order: number | null;
}

interface FatturaImportata {
  id: string; company_id: string; invoice_number: string; document_type: string | null; order_id: string | null;
  external_provider: string | null; external_sdi_id: string | null; external_xml_url: string | null;
  client_company_name: string | null; client_fiscal_code: string | null; client_vat_number: string | null;
  client_email: string | null; client_address: string | null; client_city: string | null; client_zip: string | null;
  client_country: string | null; payment_method: string | null; bank_iban: string | null;
  piano_pagamento: unknown; condizioni_pagamento: string | null; note_interne: string | null;
  invoice_lines: RigaImportata[] | null;
}

const COLONNE = "id, note_interne, company_id, invoice_number, document_type, order_id, external_provider, external_sdi_id, external_xml_url, client_company_name, client_fiscal_code, client_vat_number, client_email, client_address, client_city, client_zip, client_country, payment_method, bank_iban, piano_pagamento, condizioni_pagamento, invoice_lines(id, description, quantity, unit, unit_price, discount_percent, tax_rate, tax_nature, line_net, line_tax, line_gross, product_code, sort_order)";

/** Le righe e il riepilogo IVA dell'importata nella forma che l'anteprima nativa disegna. */
function documentoPerAnteprima(riga: DocumentoFiscale, f: FatturaImportata): DocumentoFiscale {
  const righe: RigaDocumento[] = [...(f.invoice_lines ?? [])]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((r, i) => ({
      id: r.id, numero_linea: i + 1, codice_articolo: r.product_code ?? undefined, descrizione: r.description,
      quantita: Number(r.quantity), unita_misura: r.unit ?? "", prezzo_unitario: Number(r.unit_price),
      sconto_percentuale: r.discount_percent ? Number(r.discount_percent) : undefined,
      imponibile: Number(r.line_net), aliquota_iva: String(Number(r.tax_rate)),
      natura_iva: (r.tax_nature ?? undefined) as RigaDocumento["natura_iva"],
      imposta: Number(r.line_tax), totale_riga: Number(r.line_gross),
    }));
  const perAliquota = new Map<string, RiepilogoIVA>();
  for (const r of righe) {
    const chiave = `${r.aliquota_iva}|${r.natura_iva ?? ""}`;
    const v = perAliquota.get(chiave) ?? { aliquota: r.aliquota_iva, natura: r.natura_iva, imponibile: 0, imposta: 0, esigibilita: "I" as const };
    v.imponibile += r.imponibile;
    v.imposta += r.imposta;
    perAliquota.set(chiave, v);
  }
  return {
    ...riga,
    righe,
    riepilogo_iva: [...perAliquota.values()],
    metodo_pagamento_codice: (f.payment_method?.match(/^MP\d{2}$/) ? f.payment_method : undefined) as DocumentoFiscale["metodo_pagamento_codice"],
    iban_pagamento: f.bank_iban ?? undefined,
    scadenze_pagamento: [],
  };
}

export default function DettaglioFatturaImportata() {
  const t = useT();
  const telefono = useIsMobile();
  const { id: idIndirizzo } = useParams();
  const id = useIdDocumento(idIndirizzo);
  const navigate = useNavigaDocumento();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const billing = useBillingAuthorization(true);
  const exportAllowed = !billing.scoped || billing.export;
  // Lo studio delegato consulta: incassi, riaperture e note di credito restano dell'azienda.
  const soloConsultazione = permessi.studioDelegato === true;
  const companyId = effectiveCompany?.id;
  const { data: azienda } = useAnagraficaAzienda();
  const [incasso, setIncasso] = useState<DocumentoFiscale | null>(null);
  const [daRiaprire, setDaRiaprire] = useState(false);
  const [xmlAperto, setXmlAperto] = useState(false);
  const [scarico, setScarico] = useState(false);
  const [ncLoading, setNcLoading] = useState(false);
  const [collegaNota, setCollegaNota] = useState(false);
  const esterna = useBillingMode({ facoltativo: true })?.isExternal ?? false;

  // La riga dell'elenco (stato, dovuto, incassato) e la fattura con le righe.
  const elenco = useQuery({
    queryKey: ["documenti-fiscali", "importata", companyId, id],
    enabled: !!companyId && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("documenti_fiscali_elenco_con_importate" as never)
        .select("*").eq("company_id", companyId!).eq("id", id!).eq("origine", "importata").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Fattura non trovata in questa azienda.");
      return data as unknown as DocumentoFiscale;
    },
  });
  const fattura = useQuery({
    queryKey: ["emessa-importata-dettaglio", companyId, id, "righe"],
    enabled: !!companyId && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("invoices").select(COLONNE)
        .eq("company_id", companyId!).eq("id", id!).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Fattura non trovata in questa azienda.");
      return data as unknown as FatturaImportata;
    },
  });

  const doc = useMemo(
    () => (elenco.data && fattura.data ? documentoPerAnteprima({ ...elenco.data, origine: "importata" }, fattura.data) : null),
    [elenco.data, fattura.data],
  );

  if (elenco.isError || fattura.isError) {
    const err = elenco.error ?? fattura.error;
    return (
      <div className="space-y-3 p-6">
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => navigate("/azienda/documenti")}><ArrowLeft className="h-4 w-4" /> {t("Torna ai documenti")}</Button>
        <p role="alert" className="text-sm text-destructive">{err instanceof Error ? t(err.message) : t("Fattura non disponibile.")}</p>
      </div>
    );
  }
  if (!doc || !fattura.data || !companyId) {
    return <div className="flex h-96 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  }

  const f = fattura.data;
  // Le note di Fatture in Cloud le collega la sincronizzazione: a mano solo quelle entrate da XML.
  const puoCollegareNota = doc.tipo === "nota_credito" && f.external_provider === "xml_import" && !soloConsultazione
    && !!permessi.canManagePayments && !permessi.solaLettura && (!billing.scoped || billing.edit);
  const tipoLabel = t(TIPO_LABELS[doc.tipo] ?? "Fattura");
  const residuo = residuoImportata(doc);
  const rateFattura = pagamentoDaMostrare(f as unknown as Record<string, unknown>)?.rate ?? [];
  const saldoEconomico = proiezioneSaldoDocumento(doc.totale_da_pagare, doc.importo_pagato);
  const progresso = saldoEconomico?.progresso ?? 0;
  const gestionale = f.external_provider ? (PROVIDER_LABELS[f.external_provider] ?? f.external_provider) : t("un altro programma");

  const scaricaOriginale = async () => {
    if (!f.external_xml_url || !exportAllowed) return;
    setScarico(true);
    try {
      const o = await leggiOriginaleEmessa(f.external_xml_url, companyId);
      scaricaFileOriginale(o.file, o.nome);
    } catch (e) {
      toast.error(t("File originale non scaricato"), { description: e instanceof Error ? e.message : undefined });
    } finally {
      setScarico(false);
    }
  };

  const handleCreaNC = async (modalita: "totale" | "parziale") => {
    try {
      setNcLoading(true);
      const prefilled = await creaNotaCreditoDaImportata(f.id, modalita);
      navigate("/azienda/documenti/nuovo?tipo=nota_credito", { state: { prefilled } });
    } catch (err: unknown) {
      toast.error(t("Errore nella creazione della NC"), { description: messaggioErrore(err) });
    } finally {
      setNcLoading(false);
    }
  };

  const azioniDocumento = <>
        <AzioniInvioImportata
          nomeAzienda={effectiveCompany?.name}
          senzaRighe={(f.invoice_lines ?? []).length === 0}
          fattura={{
            id: f.id, numero: doc.numero, tipo: doc.tipo, cliente: f.client_company_name, emailCliente: f.client_email,
            dataEmissione: doc.data_emissione, dataScadenza: doc.data_scadenza ?? null, totale: Number(doc.totale_documento),
          }}
        />
        {f.external_xml_url && (
          <>
            <Button size="sm" variant="secondary" className="gap-1.5" disabled={!exportAllowed} onClick={() => { if (exportAllowed) setXmlAperto(true); }}><FileCode className="h-4 w-4" />{t("Vedi XML originale")}</Button>
            <Button size="sm" variant="secondary" className="gap-1.5 max-sm:hidden" disabled={scarico || !exportAllowed} onClick={() => void scaricaOriginale()}>
              {scarico ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{t("Scarica originale")}
            </Button>
          </>
        )}
        <NuovaAttivitaCollegata kind="invoices" id={f.id} />
        {!soloConsultazione && importataPagabile(doc) && (
          <Button variant="outline" size="sm" onClick={() => setIncasso(doc)} className="gap-1.5">
            <CreditCard className="h-4 w-4" /> {t("Segna pagata")}
          </Button>
        )}
        {!soloConsultazione && siRiportaDaIncassare(doc) && (
          <Button variant="outline" size="sm" onClick={() => setDaRiaprire(true)} className="gap-1.5">
            <RotateCcw className="h-4 w-4" /> {t("Riporta da incassare")}
          </Button>
        )}
        {!esterna && !soloConsultazione && !permessi.solaLettura && ncImportataDisponibile(doc) && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={ncLoading} className="gap-1.5">
                <FileWarning className="h-4 w-4" /> {ncLoading ? t("Creazione...") : t("Crea nota di credito")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("Crea Nota di Credito")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("Nasce come documento nuovo di questo sistema, con numero proprio: va allo SDI come qualunque nota di credito. Scegli la modalità di storno per la fattura N° {numero}.", { numero: String(doc.numero ?? "") })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-3 py-2 max-sm:space-y-2 max-sm:py-0">
                <Button variant="outline" className="w-full justify-start h-auto py-3 max-sm:py-2" onClick={() => handleCreaNC("totale")}>
                  <div className="text-left"><div className="font-medium">{t("Storno totale automatico")}</div><div className="text-xs text-muted-foreground">{t("Tutte le righe importate, con cliente e totali della fattura")}</div></div>
                </Button>
                <Button variant="outline" className="w-full justify-start h-auto py-3 max-sm:py-2" onClick={() => handleCreaNC("parziale")}>
                  <div className="text-left"><div className="font-medium">{t("Storno parziale")}</div><div className="text-xs text-muted-foreground">{t("Apri l'editor per inserire le righe")}</div></div>
                </Button>
              </div>
              <AlertDialogFooter><AlertDialogCancel>{t("Annulla")}</AlertDialogCancel></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
  </>;

  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto max-md:space-y-3 max-md:p-0">
      {/* Titolo e ritorno ai documenti, come nel dettaglio nativo. */}
      {telefono ? <TestataScheda titolo={t("{tipoLabel} numero {numero}", { tipoLabel: String(tipoLabel ?? ""), numero: String(doc.numero ?? "") })} icona={FileCode} azioni={azioniDocumento}
        sotto={<><StatoSaldoDocumento documento={doc} /><span dir="auto">{nomeCliente(doc.cliente_snapshot as never)}</span><span>{formatDateShort(doc.data_emissione)}</span>
          {doc.data_scadenza && <span>{t("· scade {data_scadenza}", { data_scadenza: formatDateShort(doc.data_scadenza) })}</span>}</>} /> : <div className="flex items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch max-sm:gap-1">
        <Button variant="outline" size="sm" className="w-fit gap-1.5 max-sm:hidden" onClick={() => navigate("/azienda/documenti")}>
          <ArrowLeft className="h-4 w-4" /> {t("Torna ai documenti")}
        </Button>
        <div className="sm:text-right">
          <div className="flex items-center gap-2 sm:justify-end max-sm:flex-wrap max-sm:gap-1.5">
            <h1 className="text-xl font-semibold max-sm:text-lg max-sm:leading-tight">{t("{tipoLabel} numero {numero}", { tipoLabel: String(tipoLabel ?? ""), numero: String(doc.numero ?? "") })}</h1>
            <StatoSaldoDocumento documento={doc} />
          </div>
          <p className="text-sm text-muted-foreground max-sm:text-xs">
            {nomeCliente(doc.cliente_snapshot as never)} — {formatDateShort(doc.data_emissione)}
            {doc.data_scadenza && <span className="sm:hidden">{" "}{t("· scade {data_scadenza}", { data_scadenza: formatDateShort(doc.data_scadenza) })}</span>}
          </p>
        </div>
      </div>}

      {/* Le azioni: solo quelle che non creano né modificano il documento. */}
      {!telefono && <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-center gap-2">{azioniDocumento}</div>}

      {/* Mobile: al posto dell'anteprima A4 le righe e i due numeri che contano. */}
      <div className="space-y-2 sm:hidden">
        <KpiMobili
          voci={[
            { label: t("Totale"), valore: formatCurrency(doc.totale_documento) },
            { label: t("Da incassare"), valore: formatCurrency(residuo), tono: residuo > 0.005 ? "text-rose-600" : undefined },
          ]}
        />
        {(doc.righe ?? []).length > 0 && (
          <div className="divide-y divide-border overflow-hidden rounded-lg border bg-card">
            {(doc.righe ?? []).map((r, i) => (
              <div key={r.id ?? i} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium leading-tight">{r.descrizione}</p>
                  <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{t("{quantita} {unita_misura} × {prezzo_unitario} · IVA {aliquota_iva}%", { quantita: String(r.quantita ?? ""), unita_misura: String(r.unita_misura ?? ""), prezzo_unitario: formatCurrency(r.prezzo_unitario), aliquota_iva: String(r.aliquota_iva ?? "") })}</p>
                </div>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums">{formatCurrency(r.imponibile)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* L'anteprima, al centro, come nel dettaglio nativo. */}
      <section className="max-sm:hidden" aria-label={t("Anteprima del documento")}>
        <div className="mb-3 text-center">
          <h2 className="text-lg font-semibold">{t("Anteprima del documento")}</h2>
          <p className="text-sm text-muted-foreground">
            {f.external_xml_url ? t("per vedere l'originale premi «Vedi XML originale»") : t("l'originale è in {gestionale}", { gestionale: String(gestionale ?? "") })}
          </p>
        </div>
        <div className="mx-auto flex max-w-4xl justify-center overflow-x-auto rounded-xl border bg-muted/30 p-6 shadow-inner">
          <PreviewFattura documento={doc as unknown as EditorState} azienda={azienda ?? null} logoAziendale={effectiveCompany?.logo_url} marchio={effectiveCompany} scale={0.9} />
        </div>
        <p className="mx-auto mt-2 max-w-4xl text-center text-xs text-muted-foreground">
          {(doc.righe ?? []).length === 0
            ? t("Il gestionale ha importato solo i totali, senza le righe: il documento completo è nell'originale.")
            : t("Ricostruita dai dati importati: il documento fiscale è quello emesso dal gestionale.")}
        </p>
      </section>

      {/* Sotto: informazioni, pagamenti, commessa, gestionale — a colonne. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 max-sm:gap-3">
        <Card className="max-sm:hidden">
          <CardHeader className="pb-3"><CardTitle className="text-sm">{t("Informazioni")}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">{t("Tipo")}</span><span>{tipoLabel}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{t("Numero")}</span><span className="font-mono">{doc.numero}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{t("Data emissione")}</span><span>{formatDateShort(doc.data_emissione)}</span></div>
            {doc.data_scadenza && <div className="flex justify-between"><span className="text-muted-foreground">{t("Data scadenza")}</span><span>{formatDateShort(doc.data_scadenza)}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">{t("Cliente")}</span><span>{nomeCliente(doc.cliente_snapshot as never) || "—"}</span></div>
            {doc.cliente_snapshot?.partita_iva && <div className="flex justify-between"><span className="text-muted-foreground">P.IVA</span><span className="font-mono">{doc.cliente_snapshot.partita_iva}</span></div>}
          </CardContent>
        </Card>

        {doc.tipo !== "proforma" && (
          <Card className="max-sm:hidden">
            <CardHeader className="pb-3"><CardTitle className="text-sm">{t("Pagamenti")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {doc.incasso_esterno_da_verificare && <p role="status" className="text-sm text-amber-800">{t("Da verificare")} · Fatture in Cloud</p>}
              {importataSaldoDaVerificare(doc) && <p role="status" className="text-sm text-amber-800">{t("Ci sono registrazioni storiche da confrontare prima di aggiungere un pagamento.")}</p>}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-xs text-muted-foreground">{t("Totale")}</p><p className="font-semibold">{formatCurrency(doc.totale_documento)}</p></div>
                <div><p className="text-xs text-muted-foreground">{t("Da pagare")}</p><p className="font-semibold">{formatCurrency(doc.totale_da_pagare)}</p></div>
                <div><p className="text-xs text-muted-foreground">{t("Incassato")}</p><p className="font-semibold text-emerald-600">{formatCurrency(doc.importo_pagato)}</p></div>
                <div><p className="text-xs text-muted-foreground">{t("Residuo")}</p><p className={`font-semibold ${residuo > 0 ? "text-destructive" : ""}`}>{formatCurrency(residuo)}</p></div>
              </div>
              {(saldoEconomico?.eccedenza ?? 0) > 0.005 && <p className="text-sm">{t("Credito cliente")} · {formatCurrency(saldoEconomico!.eccedenza)}</p>}
              <Progress value={progresso} className="h-2" />
              <p className="text-xs text-muted-foreground text-center">{t("{valore}% incassato", { valore: Math.round(progresso) })}</p>
              {/* Lo storico degli incassi registrati qui, con «Annulla»: lo stesso pannello delle native. */}
              <IncassiFatturaImportata
                invoiceId={f.id}
                soloLettura={soloConsultazione}
                stato={doc.stato === "pagata" ? "pagata" : doc.importo_pagato > 0.005 ? "parziale" : "altro"}
              />
              {!soloConsultazione && importataPagabile(doc) && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => setIncasso(doc)}>
                  <CreditCard className="h-4 w-4 mr-1" /> {t("Registra incasso")}
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {/* Le rate scritte nell'XML: data, importo e metodo di ciascuna. */}
        {rateFattura.length > 0 && (
          <Card>
            <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
              <CardTitle className="text-sm">{rateFattura.length > 1 ? t("Rate ({n})", { n: rateFattura.length }) : t("Scadenza dall'XML")}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-border text-sm max-sm:px-3 max-sm:pb-3">
              {rateFattura.map((r, i) => (
                <div key={i} className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                  <span>{r.scadenza ? formatDateShort(r.scadenza) : t("Senza data")}{r.metodo ? <span className="text-muted-foreground"> · {r.metodo}</span> : null}</span>
                  <span className="font-medium tabular-nums">{r.importo != null ? formatCurrency(r.importo) : "—"}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Commessa e cliente collegati (si nasconde da solo se non c'è niente da dire). */}
        {f.external_provider ? <CollegamentiEmessaImportata companyId={companyId} fattura={f} /> : f.order_id ?
          <Button asChild variant="outline" size="sm"><Link to={`/azienda/ordini/${f.order_id}`}>{t("Apri commessa")}</Link></Button> : null}

        {/* Allegati: contratto, DDT, verbali, foto — come nel dettaglio nativo. */}
        <Card>
          <CardContent className="pt-4 max-sm:p-3">
            <AllegatiFattura companyId={companyId} madre={{ invoiceId: f.id }} allowDownload={exportAllowed} sola_lettura={billing.scoped && !billing.edit} />
            <div className="mt-4 border-t pt-4">
              <NoteInterneFattura tabella="invoices" id={f.id} companyId={companyId} valore={f.note_interne} puoModificare={!!permessi.canManagePayments && !permessi.solaLettura && (!billing.scoped || billing.edit)} chiaviDaAggiornare={["emessa-importata-dettaglio"]} />
            </div>
          </CardContent>
        </Card>

        <Card className="max-sm:hidden">
          <CardHeader className="pb-3"><CardTitle className="text-sm">{t("Gestionale")}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><span className="text-muted-foreground">{t("Emessa con")}</span><span>{gestionale}</span></div>
            {f.external_sdi_id && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{t("Identificativo SdI")}</span><span className="font-mono text-xs truncate">{f.external_sdi_id}</span></div>}
            <p className="text-xs text-muted-foreground">{t("La fattura si modifica solo nel gestionale: qui arriva a ogni sincronizzazione. Una nota di credito su di essa si può invece creare ed emettere da qui («Crea nota di credito» sopra).")}</p>
          </CardContent>
        </Card>

        {(doc.documento_correlato_id || puoCollegareNota) && (
          <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
            <CardHeader className="pb-3 max-sm:hidden"><CardTitle className="text-sm">{t("Documenti collegati")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-sm:p-0">
              {doc.documento_correlato_id && <Button variant="outline" size="sm" asChild className="w-full max-sm:h-8 max-sm:text-xs">
                <Link to={`/azienda/documenti/importata/${doc.documento_correlato_id}`}>
                  <ExternalLink className="h-4 w-4 mr-1" /> {t("Visualizza documento originale")}
                </Link>
              </Button>}
              {puoCollegareNota && <Button variant={doc.documento_correlato_id ? "ghost" : "outline"} size="sm" className="w-full max-sm:h-8 max-sm:text-xs" onClick={() => setCollegaNota(true)}>
                {doc.documento_correlato_id ? t("Cambia o togli il collegamento") : t("Collega alla fattura")}
              </Button>}
            </CardContent>
          </Card>
        )}
      </div>

      {xmlAperto && <EmessaImportataDettaglio id={f.id} companyId={companyId} apriXml onClose={() => setXmlAperto(false)} />}
      {collegaNota && <CollegaNotaEmessaDialog nota={{ id: f.id, company_id: companyId, numero: doc.numero ?? null, totale: Number(doc.totale_documento), cliente: f.client_company_name, xml: exportAllowed ? f.external_xml_url : null }} onChiudi={() => setCollegaNota(false)} />}
      <SegnaPagataImportataDialog fattura={incasso} companyId={companyId} onClose={() => setIncasso(null)} />
      <RiportaDaIncassareDialog fattura={daRiaprire ? doc : null} onClose={() => setDaRiaprire(false)} />
    </div>
  );
}

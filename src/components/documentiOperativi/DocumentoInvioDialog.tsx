import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { UniformSelect } from "@/components/ui/uniform-select";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DestinazioneDocumento } from "./DestinazioneDocumento";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import {
  applicaModelloAlDocumento,
  tipoModelloDocumento,
  condizioniDocumento,
  footerAzienda,
} from "@/lib/documentiOperativi/modello";
import { leggiModelloPdf } from "@/lib/modelliPdf/repository";
import { totaleConIva } from "@/lib/rendiconti/rendicontiGiornalieri";
import type { ModelloPdf } from "@/lib/modelliPdf/catalogo";
import { DOCUMENTI_STANDARD_VERSIONE } from "@/lib/documentiOperativi/standard";
import { Textarea } from "@/components/ui/textarea";
import {
  EmailComposeDialog,
  type ComposeContext,
  type ComposeAttachment,
} from "@/pages/azienda/email/components/EmailComposeDialog";
import {
  corpoDocumento,
  senzaPrezzi,
  erroriDocumento,
  TITOLI,
  titoloDocumento,
  nomeFileDocumento,
  modificaNumeroRigaDocumento,
  type DocumentoOperativo,
  type TipoDocumentoOperativo,
} from "@/lib/documentiOperativi/modello";
import { FileDown, Loader2, Mail, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { isValidEmail } from "@/lib/email/preferencesValidators";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const PdfPreview = lazy(() =>
  import("@/components/shared/PdfBlobLivePreviewPanel").then((m) => ({
    default: m.PdfBlobLivePreviewPanel,
  })),
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documento: DocumentoOperativo;
  context: ComposeContext;
  orderId?: string | null;
  onSent?: () => void;
  tipi?: TipoDocumentoOperativo[];
  modificaRighe?: boolean;
  initialMode?: "testo" | "pdf";
};
export function DocumentoInvioDialog(props: Props) {
  const { effectiveCompany } = useAuth();
  return props.open && effectiveCompany ? (
    <DocumentoInvioContent
      key={`${effectiveCompany.id}:${props.documento.fornitoreId ?? props.documento.numero}:${JSON.stringify([props.documento.destinatario, props.documento.pagamento, props.documento.referentiFornitore])}`}
      {...props}
    />
  ) : null;
}
function DocumentoInvioContent({
  open,
  onOpenChange,
  documento,
  context,
  orderId,
  onSent,
  tipi,
  modificaRighe = false,
  initialMode = "testo",
}: Props) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const [d, setD] = useState(() =>
    (documento.tipo === "trasporti" && !documento.rendicontoTrasporti) || documento.tipo === "economia"
      ? {
          ...documento,
          banca: effectiveCompany?.bank_name,
          iban: effectiveCompany?.bank_iban,
        }
      : documento,
  );
  const [commessaId, setCommessaId] = useState<string | null>(orderId ?? null);
  const [modo, setModo] = useState<"testo" | "pdf">(initialMode);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    blob: Blob;
    url: string;
    key: string;
  } | null>(null);
  const chiave = JSON.stringify([
    DOCUMENTI_STANDARD_VERSIONE,
    d,
    effectiveCompany?.logo_url,
    effectiveCompany ? footerAzienda(effectiveCompany) : [],
  ]);
  const blob = preview?.key === chiave ? preview.blob : null;
  const url = preview?.key === chiave ? preview.url : null;
  const [email, setEmail] = useState<ComposeContext | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const operazione = useRef(0);
  useEffect(
    () => () => {
      operazione.current++;
    },
    [],
  );
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  // Le clausole scelte nei Modelli PDF, per mostrare qui le stesse condizioni che finiranno nel PDF.
  const [modelloAzienda, setModelloAzienda] = useState<ModelloPdf | null>(null);
  const aziendaId = effectiveCompany?.id;
  useEffect(() => {
    let vivo = true;
    const carica = async (id: string): Promise<void> => {
      try {
        const m = await leggiModelloPdf(id, tipoModelloDocumento(d));
        if (vivo) setModelloAzienda(m);
      } catch {
        // Senza modello restano le condizioni standard: non è un errore da mostrare qui.
      }
    };
    if (aziendaId) void carica(aziendaId);
    return () => {
      vivo = false;
    };
  }, [aziendaId, d.tipo, d.modelloPdf]);
  if (!effectiveCompany) return null;
  const cambia = <K extends keyof DocumentoOperativo>(
    key: K,
    value: DocumentoOperativo[K],
  ) => setD((prev) => ({ ...prev, [key]: value }));
  const genera = async (documentoPdf = d, modello?: ModelloPdf) => {
    const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
    return generaPdfOperativo(documentoPdf, effectiveCompany, modello);
  };
  const anteprima = async () => {
    const op = ++operazione.current;
    setBusy(true);
    setErrore(null);
    try {
      const b = await genera();
      if (op === operazione.current)
        setPreview({ blob: b, url: URL.createObjectURL(b), key: chiave });
    } catch (e) {
      if (op === operazione.current)
        setErrore(e instanceof Error ? e.message : "PDF non disponibile");
    } finally {
      if (op === operazione.current) setBusy(false);
    }
  };
  const prepara = async () => {
    const problemi = erroriDocumento(d);
    if (
      d.destinatario.email?.trim() &&
      !isValidEmail(d.destinatario.email.trim())
    )
      problemi.push(
        "Correggi l’email del destinatario prima di preparare il messaggio.",
      );
    if (problemi.length) {
      setErrore(problemi.slice(0, 4).join(" "));
      return;
    }
    const op = ++operazione.current;
    setBusy(true);
    setErrore(null);
    let uploaded: string | null = null;
    try {
      const modello = await leggiModelloPdf(effectiveCompany.id, tipoModelloDocumento(d));
      const documentoInvio = applicaModelloAlDocumento(d, modello);
      const allegati: ComposeAttachment[] = [];
      if (modo === "pdf") {
        if (!user?.id)
          throw new Error("Accedi di nuovo per preparare l'allegato.");
        const b = await genera(documentoInvio, modello);
        if (op !== operazione.current) return;
        const name = nomeFileDocumento(d);
        const path = `${user.id}/tmp/${crypto.randomUUID()}-${name}`;
        const { error } = await supabase.storage
          .from("email-attachments")
          .upload(path, b, { contentType: "application/pdf", upsert: false });
        if (error) throw new Error(`PDF non allegato: ${error.message}`);
        uploaded = path;
        if (op !== operazione.current) {
          await supabase.storage.from("email-attachments").remove([path]);
          return;
        }
        allegati.push({
          name,
          size: b.size,
          mime: "application/pdf",
          storage_path: path,
        });
      }
      if (op !== operazione.current) return;
      setEmail({
        ...context,
        initialSubject:
          d.numero === documento.numero && d.tipo === documento.tipo
            ? context.initialSubject
            : `${titoloDocumento(d)} ${d.tipo === "richiesta" ? `[${d.numero}]` : d.numero} | ${effectiveCompany.name}`,
        initialTo: d.destinatario.email?.trim()
          ? [d.destinatario.email.trim()]
          : d.fornitoreId
            ? []
            : context.initialTo,
        initialBodyHtml: corpoDocumento(documentoInvio, effectiveCompany, modo === "pdf"),
        initialAttachments: [
          ...(context.initialAttachments ?? []),
          ...allegati,
        ],
      });
    } catch (e) {
      if (uploaded)
        await supabase.storage.from("email-attachments").remove([uploaded]);
      if (op === operazione.current) {
        const msg =
          e instanceof Error ? e.message : tr("Preparazione non riuscita");
        setErrore(msg);
        toast.error(msg);
      }
    } finally {
      if (op === operazione.current) setBusy(false);
    }
  };
  const azioniPdf = (
    <>
      <Button variant={d.rendicontoTrasporti ? "default" : "outline"} onClick={anteprima} disabled={busy}>
        <FileDown className="mr-2 h-4 w-4" />
        {tr("Anteprima PDF")}
      </Button>
      {url && (
        <Button asChild variant="outline">
          <a href={url} download={nomeFileDocumento(d)}>{tr("Scarica PDF")}</a>
        </Button>
      )}
    </>
  );
  const anteprimaPdf = blob && (
    <div className="h-[60vh] min-h-80 overflow-hidden rounded-lg border">
      <Suspense fallback={<p className="p-4 text-sm">{tr("Caricamento anteprima…")}</p>}>
        <PdfPreview
          renderBlobUrl={async () => createPdfPreviewUrl(blob)}
          depsKey={chiave}
          debounceMs={0}
          downloadFileName={nomeFileDocumento(d)}
          headerLabel={tr("Anteprima PDF documento")}
          showDownloadOnMobile
        />
      </Suspense>
    </div>
  );
  return (
    <>
      <Dialog
        open={open && !email}
        onOpenChange={(v) => {
          if (!busy) onOpenChange(v);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{d.rendicontoTrasporti ? tr("Rendiconto trasporti al cliente") : tr("Prepara documento e invio")}</DialogTitle>
            <DialogDescription>
              {d.rendicontoTrasporti
                ? tr("Controlla il cliente e i viaggi ripresi dai rapportini approvati, poi apri l’anteprima per scaricare il PDF.")
                : tr("Controlla i dati, scegli testo nell’email o PDF allegato. L’email si apre per la revisione: l’invio avviene solo dal pulsante Invia.")}
            </DialogDescription>
          </DialogHeader>
          {d.rendicontoTrasporti && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">{azioniPdf}</div>
              {anteprimaPdf}
            </div>
          )}
          <fieldset disabled={busy} className="space-y-4 disabled:opacity-70">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="doc-tipo">{tr("Documento")}</Label>
                <UniformSelect
                  id="doc-tipo"
                  value={d.tipo}
                  onChange={(e) =>
                    setD((v) => ({
                      ...v,
                      tipo: e.target.value as TipoDocumentoOperativo,
                      condizioni: undefined,
                      inversioneContabile: false,
                    }))
                  }
                  className="h-10 w-full rounded-md border bg-white px-2 text-sm"
                >
                  {(tipi ?? [d.tipo]).map((t) => (
                    <option key={t} value={t}>
                      {t === d.tipo ? titoloDocumento(d) : TITOLI[t]}
                    </option>
                  ))}
                </UniformSelect>
              </div>
              <div>
                <Label htmlFor="doc-numero">{tr("Numero / riferimento")}</Label>
                <Input
                  id="doc-numero"
                  readOnly={!modificaRighe}
                  value={d.numero}
                  onChange={(e) => cambia("numero", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="doc-data">{tr("Data documento")}</Label>
                <Input
                  id="doc-data"
                  type="date"
                  value={d.data ?? ""}
                  onChange={(e) => cambia("data", e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="doc-nome">{d.rendicontoTrasporti ? tr("Cliente") : d.tipo === "trasporti" ? tr("Trasportatore") : tr("Destinatario")}</Label>
                <Input
                  id="doc-nome"
                  value={d.destinatario.nome}
                  onChange={(e) =>
                    cambia("destinatario", {
                      ...d.destinatario,
                      nome: e.target.value,
                    })
                  }
                />
              </div>
              <div>
                <Label htmlFor="doc-email-destinatario">
                  {tr("Email destinatario")}
                </Label>
                <Input
                  id="doc-email-destinatario"
                  type="email"
                  value={d.destinatario.email ?? ""}
                  onChange={(e) =>
                    cambia("destinatario", {
                      ...d.destinatario,
                      email: e.target.value,
                    })
                  }
                  placeholder={d.rendicontoTrasporti ? tr("Email del cliente") : tr("Email ordini o referente del fornitore")}
                />
                {d.fornitoreId && (
                  <p className="mt-1 text-xs text-slate-500">
                    {tr("Ripresa dall’anagrafica di questo fornitore; puoi correggerla per questo invio.")}
                  </p>
                )}
              </div>
              {d.rendicontoTrasporti ? (
                <div>
                  <Label htmlFor="doc-commessa">{tr("Commessa")}</Label>
                  <Input id="doc-commessa" value={d.commessa ?? ""} readOnly />
                </div>
              ) : <div className="space-y-1">
                <Label>{tr("Commessa")}</Label>
                <CommessaCombobox
                  value={commessaId}
                  onChange={setCommessaId}
                  nessunaLabel={
                    d.commessa || tr("Nessuna commessa (acquisto generico)")
                  }
                  onSelection={(c) =>
                    setD((prev) => {
                      if (!c)
                        return {
                          ...prev,
                          commessa: null,
                          indirizzoCantiere: null,
                          ...(prev.destinazioneTipo === "cantiere"
                            ? {
                                destinazioneTipo: "altro" as const,
                                magazzinoId: null,
                                luogo: "",
                                referenteConsegna: "",
                                noteConsegna: "",
                              }
                            : {}),
                        };
                      return {
                        ...prev,
                        commessa: c.order_code,
                        indirizzoCantiere: c.work_address,
                        destinazioneTipo: "cantiere",
                        magazzinoId: null,
                        luogo: c.work_address || "",
                        referenteConsegna: "",
                        noteConsegna:
                          prev.destinazioneTipo === "ritiro"
                            ? ""
                            : prev.noteConsegna,
                      };
                    })
                  }
                />
                <p className="text-xs text-slate-500">
                  {tr("Cerca per codice, cliente o indirizzo. La scelta compila il riferimento e l’indirizzo nella copia; non cambia il collegamento dell’ordine originale.")}
                </p>
              </div>}
              {/* Consegna e referente del fornitore: non riguardano il rapporto dei lavori al committente (14/11/2026). */}
              {d.tipo !== "economia" && !d.rendicontoTrasporti && (
              <DestinazioneDocumento
                documento={d}
                commessaId={commessaId}
                onChange={(patch) => setD((prev) => ({ ...prev, ...patch }))}
              />
              )}
              {d.tipo !== "economia" && !!d.referentiFornitore?.length && (
                <div className="sm:col-span-2">
                  <Label htmlFor="doc-referente-scelta">
                    {tr("Referenti registrati presso il fornitore")}
                  </Label>
                  <UniformSelect
                    id="doc-referente-scelta"
                    className="h-10 w-full rounded-md border bg-white px-2 text-sm"
                    value=""
                    onChange={(e) => {
                      const r = d.referentiFornitore?.[Number(e.target.value)];
                      if (r)
                        setD((prev) => ({
                          ...prev,
                          referente: r.nome,
                          referenteEmail: r.email,
                          referenteTelefono: r.telefono,
                        }));
                    }}
                  >
                    <option value="">
                      {tr("Scegli un referente da riportare nel documento")}
                    </option>
                    {d.referentiFornitore.map((r, i) => (
                      <option key={i} value={i}>
                        {[r.nome, r.ruolo, r.email].filter(Boolean).join(" · ")}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
              )}
              {d.tipo !== "economia" && !d.rendicontoTrasporti && (<>
              <div>
                <Label htmlFor="doc-referente">{tr("Nome referente fornitore")}</Label>
                <Input
                  id="doc-referente"
                  value={d.referente ?? ""}
                  onChange={(e) => cambia("referente", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="doc-referente-email">
                  {tr("Email referente fornitore")}
                </Label>
                <Input
                  id="doc-referente-email"
                  type="email"
                  value={d.referenteEmail ?? ""}
                  onChange={(e) => cambia("referenteEmail", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="doc-referente-telefono">
                  {tr("Telefono referente fornitore")}
                </Label>
                <Input
                  id="doc-referente-telefono"
                  value={d.referenteTelefono ?? ""}
                  onChange={(e) => cambia("referenteTelefono", e.target.value)}
                />
              </div>
              </>)}
              {(
                [
                  ["periodo", "Periodo"],
                  ["riferimento", "Riferimento preventivo / documento"],

                  ["pagamento", "Condizioni di pagamento"],
                ] as const
              )
                .filter(
                  ([key]) =>
                    key === "periodo"
                      ? d.tipo === "trasporti" || d.tipo === "economia"
                      : !d.rendicontoTrasporti,
                )
                .map(([key, label]) => (
                  <div key={key}>
                    <Label htmlFor={`doc-${key}`}>{tr(label)}</Label>
                    <Input
                      id={`doc-${key}`}
                      value={d[key] ?? ""}
                      onChange={(e) => cambia(key, e.target.value)}
                    />
                  </div>
                ))}
              {(d.tipo === "servizi"
                ? [
                    ["inizioLavori", "Inizio lavori"],
                    ["fineLavori", "Fine lavori"],
                  ]
                : d.tipo === "richiesta"
                  ? [
                      ["consegna", "Materiale richiesto entro"],
                      ["scadenzaOfferta", "Rispondere entro"],
                    ]
                  : d.tipo === "economia" || d.rendicontoTrasporti
                    ? []
                    : [["consegna", "Consegna prevista"]]
              ).map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={`doc-${key}`}>{tr(label)}</Label>
                  <Input
                    id={`doc-${key}`}
                    type="date"
                    value={String(d[key as keyof DocumentoOperativo] ?? "")}
                    onChange={(e) => cambia(key as "consegna", e.target.value)}
                  />
                </div>
              ))}
            </div>
            {(d.tipo === "materiali" || d.tipo === "servizi") && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <Label htmlFor="doc-prezzi">
                  {tr("Prezzi dell’ordine da inviare")}
                </Label>
                <UniformSelect
                  id="doc-prezzi"
                  value={d.prezziDaConfermare ? "attesa" : "concordati"}
                  onChange={(e) =>
                    cambia("prezziDaConfermare", e.target.value === "attesa")
                  }
                  className="mt-1 h-10 w-full rounded-md border bg-white px-2 text-sm"
                >
                  <option value="concordati">{tr("Con prezzi concordati")}</option>
                  <option value="attesa">
                    {tr("Senza prezzi — attendo la conferma del fornitore")}
                  </option>
                </UniformSelect>
                {senzaPrezzi(d) && (
                  <p className="mt-2 text-xs text-amber-900">
                    {tr("Invii descrizioni, quantità e consegna senza prezzi, sconti, IVA o totali, sia nell’email sia nel PDF. Quando arriva la conferma del fornitore, allega l’originale all’ordine e riporta gli importi concordati.")}
                  </p>
                )}
              </div>
            )}
            {(d.tipo === "servizi" || d.tipo === "materiali") && !senzaPrezzi(d) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!d.inversioneContabile}
                  disabled={!modificaRighe && (documento.totali?.iva ?? 0) > 0}
                  onChange={(e) =>
                    setD((v) => ({
                      ...v,
                      inversioneContabile: e.target.checked,
                      totali: undefined,
                    }))
                  }
                />
                {!modificaRighe && (documento.totali?.iva ?? 0) > 0
                  ? tr("Per l’inversione contabile, aggiorna prima l’IVA nelle righe dell’ordine.")
                  : tr("Inversione contabile concordata per questo ordine")}
              </label>
            )}
            {modificaRighe && d.tipo === "economia" ? (
              <RigheEconomia
                righe={d.righe}
                iva={d.inversioneContabile ? undefined : d.ivaRendiconto}
                onChange={(righe) => cambia("righe", righe)}
              />
            ) : modificaRighe ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold">{d.rendicontoTrasporti ? tr("Viaggi dai rapportini approvati") : tr("Voci del rapporto")}</p>
                <p className="text-xs text-slate-500">
                  {d.rendicontoTrasporti
                    ? tr("Puoi completare i dati per questa copia. Gli importi sono al netto dell’IVA.")
                    : tr("Inserisci i prezzi di vendita concordati: i costi interni non vengono usati. Le modifiche valgono per questo documento e non cambiano i rapportini originali.")}
                </p>
                {d.righe.map((r, i) => (
                  <div
                    key={r.origineId ?? i}
                    className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4"
                  >
                    {d.rendicontoTrasporti && <p className="col-span-full text-sm font-medium">{i + 1}. {r.descrizione}</p>}
                    {(d.tipo === "trasporti"
                      ? [
                          ["data", "Data viaggio"],
                          ["carico", "Carico"],
                          ["scarico", "Scarico"],
                          ["mezzo", "Mezzo"],
                          ["ddt", "Bolla"],
                        ]
                      : [
                          ["gruppo", "Intervento / data"],
                          ["descrizione", "Descrizione"],
                          ["unita", "U.M."],
                        ]
                    )
                      .filter(
                        ([key]) =>
                          d.tipo !== "economia" ||
                          (key !== "iva" && key !== "sconto"),
                      )
                      .map(([key, label]) => (
                        <label className="text-xs" key={key}>
                          {tr(label)}
                          <Input
                            type={key === "data" ? "date" : "text"}
                            aria-label={tr("{label} voce {i}", { label: tr(String(label ?? "")), i: i + 1 })}
                            value={String(r[key as keyof typeof r] ?? "")}
                            onChange={(e) =>
                              cambia(
                                "righe",
                                d.righe.map((v, n) =>
                                  n === i ? { ...v, [key]: e.target.value } : v,
                                ),
                              )
                            }
                          />
                        </label>
                      ))}
                    {(d.tipo === "trasporti"
                      ? [
                          ["oreUomo", "Ore uomo"],
                          ["oreMezzo", "Ore mezzo"],
                          ...(d.rendicontoTrasporti
                            ? [
                                ...(r.unita === "km" ? [] : [["km", "Km percorsi"]]),
                                ["quantita", r.unita === "km" ? "Km percorsi" : r.unita === "viaggio" ? "Viaggi" : tr("Quantità ({unita})", { unita: String(r.unita ?? "") })],
                                ["prezzo", r.unita === "km" ? "Tariffa €/km" : "Prezzo unitario"],
                              ]
                            : [["prezzo", "Importo viaggio"], ["iva", "IVA %"]]),
                        ]
                      : [
                          ["quantita", "Quantità"],
                          ["prezzo", "Prezzo unitario"],
                          ["sconto", "Sconto %"],
                          ["iva", "IVA %"],
                        ]
                    )
                      .filter(
                        ([key]) =>
                          d.tipo !== "economia" ||
                          (key !== "iva" && key !== "sconto"),
                      )
                      .map(([key, label]) => (
                        <label className="text-xs" key={key}>
                          {tr(label)}
                          <Input
                            type="number"
                            min="0"
                            max={
                              key === "iva" || key === "sconto"
                                ? 100
                                : undefined
                            }
                            step="0.01"
                            aria-label={tr("{label} voce {i}", { label: tr(String(label ?? "")), i: i + 1 })}
                            value={r[key as "quantita" | "prezzo" | "sconto" | "iva" | "km" | "oreUomo" | "oreMezzo"] ?? ""}
                            onChange={(e) =>
                              cambia(
                                "righe",
                                d.righe.map((v, n) =>
                                  n === i
                                    ? modificaNumeroRigaDocumento(v, key, e.target.value)
                                    : v,
                                ),
                              )
                            }
                          />
                        </label>
                      ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!!d.rendicontoTrasporti && d.righe.length === 1}
                      onClick={() =>
                        cambia(
                          "righe",
                          d.righe.filter((_, n) => n !== i),
                        )
                      }
                    >{tr("Rimuovi voce {i}", { i: i + 1 })}</Button>
                  </div>
                ))}
                {!d.rendicontoTrasporti && <Button
                  variant="outline"
                  onClick={() =>
                    cambia("righe", [
                      ...d.righe,
                      {
                        descrizione: "",
                        unita: d.tipo === "trasporti" ? "viaggio" : "h",
                        quantita: 1,
                        prezzo: null,
                        iva: null,
                      },
                    ])
                  }
                >
                  {tr("Aggiungi voce")}
                </Button>}
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 p-3 text-sm">
                {tr(d.righe.length === 1 ? "{n} voce dal documento originale." : "{n} voci dal documento originale.", { n: d.righe.length })}{" "}
                {d.tipo === "richiesta"
                  ? tr("La richiesta riporta descrizioni e quantità, con le colonne economiche vuote da compilare dal fornitore.")
                  : senzaPrezzi(d)
                    ? tr("La copia riporta descrizioni e quantità, con spazi vuoti per la conferma dei prezzi.")
                    : tr("La copia include quantità, prezzi, sconti e IVA.")}{" "}
                {tr("Per cambiare le voci, modifica prima il documento originale.")}
              </p>
            )}
            <div>
              <Label htmlFor="doc-note">
                {d.tipo === "richiesta"
                  ? tr("Note della richiesta per il destinatario")
                  : d.tipo === "economia" || d.tipo === "trasporti"
                    ? tr("Note del rapporto per il destinatario")
                    : tr("Note dell’ordine per il destinatario")}
              </Label>
              <Textarea
                id="doc-note"
                value={d.note ?? ""}
                onChange={(e) => cambia("note", e.target.value)}
                placeholder={
                  d.rendicontoTrasporti
                    ? tr("Note per il cliente sui viaggi del periodo")
                    : d.tipo === "economia"
                    ? tr("Es. lavori eseguiti su richiesta del vostro direttore lavori; prezzi come da listino concordato.")
                    : tr("Accordi con il fornitore, caratteristiche richieste, imballo o altre indicazioni…")
                }
                rows={4}
              />
              <p className="mt-1 text-xs text-slate-500">
                {tr("Le note del documento originale sono già riportate qui. Queste note compaiono nella copia PDF e nell’email completa; le note interne restano escluse.")}
              </p>
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!d.noteNelMessaggio}
                  onChange={(e) => cambia("noteNelMessaggio", e.target.checked)}
                />
                {tr("Riporta le note anche nel messaggio che accompagna il PDF")}
              </label>
            </div>
            <details className="rounded-lg border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-semibold">
                {d.rendicontoTrasporti ? tr("Condizioni del rendiconto") : tr("Consegna, condizioni e note delle singole voci")}
              </summary>
              <div className="mt-3 space-y-3">
                {!d.rendicontoTrasporti && <div>
                  <Label htmlFor="doc-consegna-note">
                    {tr("Istruzioni per consegna o accesso al cantiere")}
                  </Label>
                  <Textarea
                    id="doc-consegna-note"
                    value={d.noteConsegna ?? ""}
                    onChange={(e) => cambia("noteConsegna", e.target.value)}
                    placeholder={tr("Orari di scarico, preavviso, referente, mezzi necessari…")}
                  />
                </div>}
                <div>
                  <Label htmlFor="doc-condizioni">
                    {tr("Condizioni da riportare nella copia")}
                  </Label>
                  <Textarea
                    id="doc-condizioni"
                    rows={4}
                    value={condizioniDocumento(
                      applicaModelloAlDocumento(
                        { ...d, prezziDaConfermare: false },
                        modelloAzienda ?? undefined,
                      ),
                    )}
                    onChange={(e) => cambia("condizioni", e.target.value)}
                  />
                </div>
                {!modificaRighe &&
                  d.righe.map((r, i) => (
                    <div key={i}>
                      <Label htmlFor={`doc-nota-riga-${i}`}>
                        {i + 1}. {r.descrizione}
                      </Label>
                      <Textarea
                        id={`doc-nota-riga-${i}`}
                        value={r.nota ?? ""}
                        onChange={(e) =>
                          cambia(
                            "righe",
                            d.righe.map((v, n) =>
                              n === i ? { ...v, nota: e.target.value } : v,
                            ),
                          )
                        }
                        placeholder={tr("Nota per questa voce: finitura, dimensioni, confezione, lavorazione…")}
                      />
                    </div>
                  ))}
                {!d.rendicontoTrasporti && <p className="text-xs text-slate-500">
                  {tr("Le modifiche qui valgono per la copia da inviare. Per conservarle nell’ordine, modifica le note nella scheda dell’ordine.")}
                </p>}
              </div>
            </details>
            <div
              role="radiogroup"
              aria-label={tr("Come inviare il documento")}
              className="grid gap-2 sm:grid-cols-2"
            >
              {(
                [
                  ["testo", "Testo completo nell’email", Mail],
                  ["pdf", "PDF allegato con messaggio breve", Paperclip],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={modo === value}
                  onClick={() => setModo(value)}
                  className={`flex items-center gap-2 rounded-xl border p-3 text-left text-sm ${modo === value ? "border-orange-400 bg-orange-50 font-semibold" : "border-slate-200"}`}
                >
                  <Icon className="h-4 w-4" />
                  {tr(label)}
                </button>
              ))}
            </div>
            {!d.rendicontoTrasporti && <p className="text-xs text-slate-500">
              {tr("PDF standard: logo in alto; dati dell’azienda nel piè di pagina, su massimo due righe.")}
            </p>}
            {errore && (
              <p role="alert" className="text-sm text-red-700">
                {errore}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              {!d.rendicontoTrasporti && azioniPdf}
              <Button className="ml-auto" onClick={prepara}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {tr("Prepara email")}
              </Button>
            </div>
          </fieldset>
          {!d.rendicontoTrasporti && anteprimaPdf}
        </DialogContent>
      </Dialog>
      {email && (
        <EmailComposeDialog
          open={open}
          onOpenChange={(v) => {
            if (!v) {
              setEmail(null);
              onOpenChange(false);
            }
          }}
          context={email}
          orderId={commessaId}
          onSent={onSent}
        />
      )}
    </>
  );
}

/**
 * Le voci del rapporto lavori in economia, compatte (14/11/2026): una riga per voce, raggruppate per
 * intervento, con l'importo calcolato e il totale. Prima ogni voce era un riquadro di cinque campi.
 */
function RigheEconomia({ righe, iva, onChange }: {
  righe: DocumentoOperativo["righe"];
  /** L'IVA scelta sulla commessa (28/11/2026): qui si vede lo stesso conto che finirà sul PDF. */
  iva?: { pct: number; compresa: boolean };
  onChange: (righe: DocumentoOperativo["righe"]) => void;
}) {
  const t = useT();
  const euro = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const importo = (r: DocumentoOperativo["righe"][number]) =>
    r.prezzo == null ? null : Math.round(Number(r.quantita || 0) * Number(r.prezzo) * 100) / 100;
  const totale = righe.reduce((s, r) => s + (importo(r) ?? 0), 0);
  const daDefinire = righe.filter((r) => r.prezzo == null).length;
  // Lo stesso conto del documento: imponibile, IVA e totale secondo la scelta della commessa.
  const conIva = totaleConIva(totale, iva ? { iva_pct: iva.pct, iva_compresa: iva.compresa, inversione: false } : null);
  const cambiaRiga = (i: number, patch: Partial<DocumentoOperativo["righe"][number]>) =>
    onChange(righe.map((v, n) => (n === i ? { ...v, ...patch } : v)));
  const numero = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  let gruppo: string | undefined;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{t("Voci del rapporto")}</p>
        <p className="text-xs text-slate-500">{t("Prezzi di vendita: i costi interni non ci sono. Le modifiche valgono solo per questo documento.")}</p>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">{t("Voce")}</th>
              <th className="w-20 px-1 py-1.5 text-left font-medium">U.M.</th>
              <th className="w-20 px-1 py-1.5 text-right font-medium">{t("Q.tà")}</th>
              <th className="w-24 px-1 py-1.5 text-right font-medium">{t("Prezzo")}</th>
              <th className="w-24 px-2 py-1.5 text-right font-medium">{t("Importo")}</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {righe.map((r, i) => {
              const nuovoGruppo = r.gruppo && r.gruppo !== gruppo;
              gruppo = r.gruppo ?? gruppo;
              const imp = importo(r);
              return [
                nuovoGruppo ? (
                  <tr key={`g-${i}`} className="border-t bg-slate-50/60">
                    <td colSpan={6} className="px-2 py-1 text-xs font-medium text-slate-600">{r.gruppo}</td>
                  </tr>
                ) : null,
                <tr key={i} className="border-t">
                  <td className="px-1 py-1">
                    <Input aria-label={t("Descrizione voce {i}", { i: i + 1 })} className="h-8 text-sm" value={r.descrizione}
                      onChange={(e) => cambiaRiga(i, { descrizione: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={t("U.M. voce {i}", { i: i + 1 })} className="h-8 text-sm" value={r.unita}
                      onChange={(e) => cambiaRiga(i, { unita: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={t("Quantità voce {i}", { i: i + 1 })} inputMode="decimal" className="h-8 text-right text-sm tabular-nums" value={r.quantita ?? ""}
                      onChange={(e) => cambiaRiga(i, { quantita: numero(e.target.value) ?? 0, importo: undefined })} />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={t("Prezzo unitario voce {i}", { i: i + 1 })} inputMode="decimal" placeholder={t("da definire")} className="h-8 text-right text-sm tabular-nums" value={r.prezzo ?? ""}
                      onChange={(e) => cambiaRiga(i, { prezzo: numero(e.target.value), importo: undefined })} />
                  </td>
                  <td className={`px-2 py-1 text-right tabular-nums ${imp == null ? "text-amber-700" : ""}`}>{imp == null ? t("da definire") : euro(imp)}</td>
                  <td className="px-1 py-1 text-right">
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Rimuovi voce {i}", { i: i + 1 })}
                      onClick={() => onChange(righe.filter((_, n) => n !== i))}>×</Button>
                  </td>
                </tr>,
              ];
            })}
          </tbody>
          <tfoot className="border-t bg-slate-50">
            {iva && (
              <tr>
                <td colSpan={4} className="px-2 py-1 text-right text-xs text-slate-600">
                  {iva.compresa
                    ? t("Imponibile (IVA {pct}% compresa)", { pct: iva.pct })
                    : t("Imponibile")} · {t("IVA {pct}%", { pct: iva.pct })}
                </td>
                <td className="px-2 py-1 text-right text-xs tabular-nums">{euro(conIva.imponibile)} · {euro(conIva.iva)}</td>
                <td />
              </tr>
            )}
            <tr>
              <td colSpan={4} className="px-2 py-1.5 text-right text-xs text-slate-600">
                {iva ? (iva.compresa ? t("Totale (IVA compresa)") : t("Totale IVA inclusa")) : t("Totale IVA esclusa")}
                {daDefinire ? ` ${t(daDefinire === 1 ? "(parziale: {n} voce da definire)" : "(parziale: {n} voci da definire)", { n: daDefinire })}` : ""}
              </td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{euro(conIva.totale)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <Button variant="outline" size="sm"
        onClick={() => onChange([...righe, { gruppo: righe.at(-1)?.gruppo, descrizione: "", unita: "h", quantita: 1, prezzo: null, iva: null }])}>
        {t("Aggiungi voce")}
      </Button>
    </div>
  );
}


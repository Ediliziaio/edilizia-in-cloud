import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * DocumentoEstrattoPanel — MP-EMAIL-AI-06/07/09 · UI ponte allegati → gestionale
 *
 * Per ogni allegato PDF: "Estrai dati". Le bozze (card di revisione) mostrano
 * campi precompilati, incerti EVIDENZIATI, alert IBAN anti-frode, duplicato SDI.
 * Sui DDT: "Crea carico" (MP-07, confronto ODA). Sulle fatture con scadenza:
 * "Rileva scadenza" (MP-09 → Cashflow previsionale). Mai registrazione automatica.
 */
import { useMemo } from "react";
import { FileText, ScanText, AlertTriangle, CheckCircle2, XCircle, Loader2, Copy, PackageCheck, Truck, CalendarClock, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { apriFileRiservato } from "@/lib/storagePrivato";
import { StatoCodaAllegati } from "./StatoCodaAllegati";
import {
  useEstraiAllegato,
  useDocumentiEstrattiPerEmail,
  useAggiornaStatoDocumentoEstratto,
  useCreaCaricoDdt,
  useCarichiDdtPerEmail,
  useCarichiDdtPerDocumento,
  useAggiornaStatoCaricoDdt,
  useRilevaScadenza,
  useScadenzeBozzePerEmail,
  useScadenzeBozzePerDocumento,
  useConfermaScadenza,
  useScartaScadenza,
  type DocumentoEstratto,
} from "@/lib/email-ai/hooks";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type Attachment = { filename?: string; size?: number; mime?: string; storage_path?: string };

const CAMPO_LABEL: Record<string, string> = {
  fornitore_ragione_sociale: "Fornitore",
  piva: "P.IVA",
  codice_fiscale: "Cod. Fiscale",
  numero: "Numero",
  data: "Data",
  imponibile: "Imponibile",
  iva: "IVA",
  totale: "Totale",
  aliquota: "Aliquota",
  scadenza: "Scadenza",
  iban: "IBAN",
  causale_trasporto: "Causale trasp.",
  riferimento_ordine: "Rif. ordine",
};

/**
 * Perché il PDF non si è aperto, in italiano. Dello storage arrivano messaggi tecnici in inglese
 * («Object not found» è anche ciò che dice quando il permesso manca): l'unico che si mostra com'è
 * è quello del blocco delle schede, già scritto per l'utente.
 */
function motivoPdfNonAperto(e: unknown): string {
  if (e instanceof Error && /bloccato l.apertura/i.test(e.message)) return e.message;
  return "Il file non è disponibile, o non hai il permesso di aprirlo.";
}

function documentoLeggibile(a: Attachment): boolean {
  const f = (a.filename || "").toLowerCase();
  const m = (a.mime || "").toLowerCase();
  return /\.(pdf|jpe?g|png|webp)$/.test(f) || m.includes("pdf") || /^image\/(jpeg|png|webp)$/.test(m);
}

export function DocumentoEstrattoPanel({ emailId, attachments }: { emailId: string; attachments: Attachment[] }) {
  const t = useT();
  const canConfirm = useNativeEmailAction("email_operativa.10");
  const estrai = useEstraiAllegato();
  const { data: drafts } = useDocumentiEstrattiPerEmail(emailId);
  const allegatiLeggibili = useMemo(() => attachments.map((a, i) => ({ a, i })).filter(({ a }) => documentoLeggibile(a)), [attachments]);

  if (allegatiLeggibili.length === 0) return null;

  const draftByPath = new Map<string, DocumentoEstratto>();
  for (const d of drafts ?? []) if (d.pdf_storage_path) draftByPath.set(d.pdf_storage_path, d);

  return (
    <div className="px-3 pb-3 space-y-2">
      <StatoCodaAllegati />
      <div className="flex flex-wrap gap-2">
        {allegatiLeggibili.map(({ a, i }) => {
          const existing = a.storage_path ? draftByPath.get(a.storage_path) : undefined;
          const busy = estrai.isPending && estrai.variables?.attachment_index === i;
          return (
            <Button
              key={i}
              size="sm"
              variant={existing ? "secondary" : "outline"}
              className="h-11 gap-1.5 text-xs sm:h-8"
              disabled={!canConfirm || busy}
              onClick={() => estrai.mutate({ email_id: emailId, attachment_index: i, rileggi: !!existing })}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanText className="h-3.5 w-3.5" />}
              {existing ? t("Ri-estrai") : t("Estrai dati")}
              <span className="max-w-[120px] truncate text-muted-foreground">{a.filename || `documento-${i + 1}`}</span>
            </Button>
          );
        })}
      </div>

      {(drafts ?? []).filter((d) => d.stato !== "scartato").map((d) => (
        <DraftCard key={d.id} draft={d} emailId={emailId} />
      ))}

      <CarichiSection emailId={emailId} />
      <ScadenzeSection emailId={emailId} />
    </div>
  );
}

/**
 * I carichi di magazzino proposti da un DDT. Nel pannello dell'email si legge per email;
 * nell'elenco «Documenti da confermare» per documento (vale anche senza email).
 */
export function CarichiSection({ emailId, documentoId }: { emailId?: string | null; documentoId?: string | null }) {
  const t = useT();
  const perEmail = useCarichiDdtPerEmail(documentoId ? null : emailId);
  const perDocumento = useCarichiDdtPerDocumento(documentoId);
  const carichi = documentoId ? perDocumento.data : perEmail.data;
  const aggiorna = useAggiornaStatoCaricoDdt();
  // Confermare o scartare un carico muove il magazzino: solo chi può modificarlo (come il database).
  const puoCaricare = useNativeEmailAction("email_operativa.10", !!usePermissions().canEditWarehouse);
  const visibili = (carichi ?? []).filter((c) => c.stato !== "scartato");
  if (visibili.length === 0) return null;
  return (
    <>
      {visibili.map((c) => (
        <div key={c.id} className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 text-xs">
          <div className="mb-2 flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-indigo-600" />
            <span className="font-semibold text-indigo-900">{c.ddt_numero ? t("Carico da bolla n. {numero}", { numero: String(c.ddt_numero) }) : t("Carico da bolla")}</span>
            {c.purchase_order_numero ? (
              <Badge variant="outline" className="bg-white text-[10px]">ODA {c.purchase_order_numero}</Badge>
            ) : (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 text-[10px]">{t("Nessun ordine collegato")}</Badge>
            )}
            {c.stato === "confermato" && <Badge className="bg-emerald-600 text-[10px]">{t("Confermato")}</Badge>}
            {c.stato === "confermato" && c.ddt_ricezione_id && (
              <a href={`/azienda/ddt/${c.ddt_ricezione_id}`} className="text-[11px] font-medium text-primary underline-offset-2 hover:underline">
                {t("Apri la bolla")}
              </a>
            )}
            {c.scostamenti_totali > 0 && (
              <Badge variant="outline" className="border-rose-300 bg-rose-50 text-rose-700 text-[10px]">{t("{scostamenti_totali} scostamenti", { scostamenti_totali: String(c.scostamenti_totali ?? "") })}</Badge>
            )}
          </div>

          {c.avviso_ordine && <p className="mb-2 text-amber-800">{c.avviso_ordine}</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-2 font-medium">{t("Articolo")}</th>
                  <th className="px-1 text-right font-medium">{t("In bolla")}</th>
                  <th className="px-1 text-right font-medium">
                    {c.righe.some(r => r.qta_residua != null) ? t("Da ricevere") : t("Ordinato")}
                  </th>
                  <th className="px-1 text-right font-medium">Δ</th>
                </tr>
              </thead>
              <tbody>
                {c.righe.map((r, i) => {
                  const diff = r.scostamento;
                  const bad = diff == null || diff !== 0;
                  return (
                    <tr key={i} className={cn("border-t border-indigo-100", bad && "bg-rose-50/60")}>
                      <td className="py-1 pr-2">
                        <span className="font-medium text-slate-800">{r.descrizione || r.codice || "—"}</span>
                        {r.note && <span className="ml-1 text-[10px] text-rose-600">({r.note})</span>}
                      </td>
                      <td className="px-1 text-right tabular-nums">{r.qta_bolla}</td>
                      <td className="px-1 text-right tabular-nums">{r.qta_residua ?? r.qta_ordine ?? "—"}</td>
                      <td className={cn("px-1 text-right tabular-nums font-semibold", bad ? "text-rose-700" : "text-emerald-700")}>
                        {diff == null ? "n/d" : diff > 0 ? `+${diff}` : diff}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {c.stato !== "confermato" && puoCaricare && (
            <div className="mt-3 flex gap-2">
              <Button size="sm" className="h-8 gap-1 bg-emerald-600 text-xs hover:bg-emerald-700"
                      disabled={aggiorna.isPending}
                      onClick={() => aggiorna.mutate({ id: c.id, stato: "confermato", email_id: emailId ?? undefined, documento_estratto_id: c.documento_estratto_id })}>
                <CheckCircle2 className="h-3.5 w-3.5" /> {t("Registra la bolla")}
              </Button>
              <Button size="sm" variant="outline" className="h-8 gap-1 text-xs"
                      disabled={aggiorna.isPending}
                      onClick={() => aggiorna.mutate({ id: c.id, stato: "scartato", email_id: emailId ?? undefined })}>
                <XCircle className="h-3.5 w-3.5" /> {t("Scarta")}
              </Button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/** Le scadenze rilevate da una fattura: per email nel pannello, per documento nell'elenco unico. */
export function ScadenzeSection({ emailId, documentoId }: { emailId?: string | null; documentoId?: string | null }) {
  const t = useT();
  const perEmail = useScadenzeBozzePerEmail(documentoId ? null : emailId);
  const perDocumento = useScadenzeBozzePerDocumento(documentoId);
  const scadenze = documentoId ? perDocumento.data : perEmail.data;
  const conferma = useConfermaScadenza();
  const scarta = useScartaScadenza();
  // «Aggiungi a scadenzario» scrive una scadenza: il database lo concede a chi
  // ha Scadenzario, Fatturazione, Tesoreria o Pagamenti (email_scadenza_conferma).
  const p = usePermissions();
  const canConfirm = useNativeEmailAction("email_operativa.10", !p.solaLettura);
  const puoScadenzario = p.canViewScadenzario || p.canViewBilling || p.canViewTesoreria || p.canManagePayments;
  const visibili = (scadenze ?? []).filter((s) => s.stato !== "scartata");
  if (!puoScadenzario || visibili.length === 0) return null;
  return (
    <>
      {visibili.map((s) => {
        const entrata = s.direzione === "entrata";
        return (
          <div key={s.id} className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 text-xs">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <CalendarClock className="h-4 w-4 text-teal-700" />
              <span className="font-semibold text-teal-900">{t("Scadenza rilevata")}</span>
              <Badge variant="outline" className={cn("gap-1 text-[10px]", entrata ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-rose-300 bg-rose-50 text-rose-700")}>
                {entrata ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                {entrata ? t("Incasso") : t("Pagamento")}
              </Badge>
              {s.stato === "aggiunta" && <Badge className="bg-emerald-600 text-[10px]">{t("In scadenzario")}</Badge>}
              {s.dedup_scadenza_id && s.stato !== "aggiunta" && (
                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 text-[10px]">{t("Già presente")}</Badge>
              )}
            </div>
            <p className="text-[12px] text-slate-800">
              <b>{new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(s.amount)}</b>
              {" · "}{t("entro il {data}", { data: new Date(s.due_date).toLocaleDateString(intlCampo()) })}
              {s.descrizione ? ` · ${s.descrizione}` : ""}
            </p>
            {s.stato !== "aggiunta" && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" className="h-8 gap-1 bg-teal-600 text-xs hover:bg-teal-700"
                        disabled={!canConfirm || conferma.isPending}
                        onClick={() => conferma.mutate({ id: s.id, email_id: emailId ?? undefined })}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t("Aggiungi a scadenzario")}
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1 text-xs"
                        disabled={!canConfirm || scarta.isPending}
                        onClick={() => scarta.mutate({ id: s.id, email_id: emailId ?? undefined })}>
                  <XCircle className="h-3.5 w-3.5" /> {t("Scarta")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/** La bozza letta da un allegato, con i suoi dati, gli avvisi e le azioni (conferma, scarta, carico, scadenza). */
export function DraftCard({ draft, emailId }: { draft: DocumentoEstratto; emailId?: string | null }) {
  const t = useT();
  const canConfirm = useNativeEmailAction("email_operativa.10");
  const aggiorna = useAggiornaStatoDocumentoEstratto();
  const creaCarico = useCreaCaricoDdt();
  const rilevaScadenza = useRilevaScadenza();
  const incerti = new Set(draft.dati_incerti || []);
  const campi = draft.campi || {};
  const righe = (campi as Record<string, unknown>).righe;
  const isDdt = (draft.tipo || "").toLowerCase() === "ddt" || (Array.isArray(righe) && righe.length > 0);
  const hasScadenza = !!campi.scadenza?.valore && !!campi.totale?.valore;
  const ordered = Object.keys(CAMPO_LABEL).filter((k) => campi[k]?.valore != null && campi[k]?.valore !== "");
  const bucketPdf = draft.pdf_storage_bucket;
  const percorsoPdf = draft.pdf_storage_path;

  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-xs">
      <div className="mb-2 flex items-center gap-2">
        <FileText className="h-4 w-4 text-blue-600" />
        <span className="font-semibold capitalize text-blue-900">{(draft.tipo || "documento").replace("_", " ")}</span>
        {draft.confidenza_tipo != null && (
          <Badge variant="outline" className="bg-white text-[10px]">{Math.round(draft.confidenza_tipo * 100)}%</Badge>
        )}
        {draft.stato === "confermato" && <Badge className="bg-emerald-600 text-[10px]">{t("Confermato")}</Badge>}
        {draft.stato === "duplicato" && (
          <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 text-[10px]">
            <Copy className="mr-1 h-3 w-3" /> {t("Già presente (SDI)")}
          </Badge>
        )}
      </div>

      {draft.iban_alert && (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 p-2 text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span><b>{t("IBAN diverso dal solito.")}</b> {t("Verifica con una telefonata prima di pagare (possibile frode del cambio IBAN).")}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
        {ordered.map((k) => {
          const v = campi[k]?.valore;
          const uncertain = incerti.has(k);
          return (
            <div key={k} className="min-w-0">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{CAMPO_LABEL[k]}</div>
              <div className={cn("truncate font-medium", uncertain ? "rounded bg-yellow-200/70 px-1 text-yellow-900" : "text-slate-800")}
                   title={uncertain ? t("Dato incerto — controlla sull'anteprima") : String(v)}>
                {String(v)}
              </div>
            </div>
          );
        })}
      </div>

      {draft.note && <p className="mt-2 text-[11px] italic text-muted-foreground">{draft.note}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {/* I campi incerti si controllano sul documento: serve poterlo aprire da qui. */}
        {bucketPdf && percorsoPdf && (
          <Button size="sm" variant="outline" className="h-8 gap-1 text-xs"
                  onClick={() => void apriFileRiservato(bucketPdf, percorsoPdf).catch((e: unknown) =>
                    toast.error(t("Non riesco ad aprire il documento"), { description: t(motivoPdfNonAperto(e)) }))}>
            <FileText className="h-3.5 w-3.5" />
            {t("Apri originale")}
          </Button>
        )}
        {isDdt && (
          <Button size="sm" variant="secondary" className="h-8 gap-1 text-xs"
                  disabled={!canConfirm || creaCarico.isPending}
                  onClick={() => creaCarico.mutate({ documento_estratto_id: draft.id, email_id: emailId ?? undefined })}>
            {creaCarico.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Truck className="h-3.5 w-3.5" />}
            {t("Crea carico magazzino")}
          </Button>
        )}
        {hasScadenza && (
          <Button size="sm" variant="secondary" className="h-8 gap-1 text-xs"
                  disabled={!canConfirm || rilevaScadenza.isPending}
                  onClick={() => rilevaScadenza.mutate({ documento_estratto_id: draft.id, email_id: emailId ?? undefined })}>
            {rilevaScadenza.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
            {t("Rileva scadenza")}
          </Button>
        )}
      </div>

      {draft.stato !== "confermato" && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="h-8 gap-1 bg-emerald-600 text-xs hover:bg-emerald-700"
                  disabled={!canConfirm || aggiorna.isPending}
                  onClick={() => aggiorna.mutate({ id: draft.id, stato: "confermato", email_id: emailId ?? undefined })}>
            <CheckCircle2 className="h-3.5 w-3.5" /> {t("Conferma")}
          </Button>
          <Button size="sm" variant="outline" className="h-8 gap-1 text-xs"
                  disabled={!canConfirm || aggiorna.isPending}
                  onClick={() => aggiorna.mutate({ id: draft.id, stato: "scartato", email_id: emailId ?? undefined })}>
            <XCircle className="h-3.5 w-3.5" /> {t("Scarta")}
          </Button>
        </div>
      )}
    </div>
  );
}

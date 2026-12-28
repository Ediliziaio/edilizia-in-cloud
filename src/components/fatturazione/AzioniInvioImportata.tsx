import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
import { useBillingAuthorization } from "@/hooks/useBillingAuthorization";
import { useEffect, useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Loader2, Mail, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { StoricoEmailDocumento } from "@/components/fatturazione/StoricoEmailDocumento";

/**
 * «Stampa PDF» e «Invia per e-mail» di una fattura importata da un altro gestionale.
 * Non creano né modificano il documento: lo stampano dai dati importati
 * (generate-invoice-pdf) e lo spediscono al cliente (send-invoice-email), come
 * faceva il vecchio dettaglio di /azienda/fatturazione/:id.
 */
export interface FatturaDaInviare {
  id: string;
  numero: string;
  tipo: "fattura" | "nota_credito" | "proforma" | string;
  cliente: string | null;
  emailCliente: string | null;
  dataEmissione: string | null;
  dataScadenza: string | null;
  totale: number;
}

const ETICHETTA: Record<string, string> = { nota_credito: "Nota di credito", proforma: "Proforma" };

export function AzioniInvioImportata(
  { fattura, nomeAzienda, senzaRighe = false }:
  { fattura: FatturaDaInviare; nomeAzienda?: string | null; /** Documento dello storico, senza righe: si avvisa prima di spedirlo. */ senzaRighe?: boolean },
) {
  const t = useT();
  const billing=useBillingAuthorization(true);
  const canPrepare = useNativeEmailAction("email_documenti.1");
  const canSend = useNativeEmailAction("email_documenti.2", canPrepare);
  const isMobile = useIsMobile();
  const [aperto, setAperto] = useState(false);
  const [destinatario, setDestinatario] = useState("");
  const [oggetto, setOggetto] = useState("");
  const [messaggio, setMessaggio] = useState("");
  const [invio, setInvio] = useState(false);
  const [stampa, setStampa] = useState(false);
  const etichetta = ETICHETTA[fattura.tipo] ?? "Fattura";

  // Precompila solo i campi vuoti: le modifiche dell'utente restano.
  useEffect(() => {
    if (!aperto) return;
    const azienda = nomeAzienda || "";
    if (fattura.emailCliente) setDestinatario((p) => p || fattura.emailCliente!);
    setOggetto((p) => p || `${etichetta} N° ${fattura.numero || "—"}${azienda ? ` — ${azienda}` : ""}`);
    setMessaggio((p) => {
      if (p) return p;
      const data = fattura.dataEmissione ? format(new Date(fattura.dataEmissione), "dd/MM/yyyy", { locale: it }) : "";
      const scadenza = fattura.dataScadenza ? format(new Date(fattura.dataScadenza), "dd/MM/yyyy", { locale: it }) : "";
      return [
        `Gentile ${fattura.cliente || "Cliente"},`,
        ``,
        `in allegato trovate la ${etichetta.toLowerCase()} N° ${fattura.numero || "—"}${data ? ` del ${data}` : ""} per un importo di ${formatCurrency(fattura.totale)}.`,
        scadenza ? `Vi ricordiamo che il termine di pagamento è il ${scadenza}.` : ``,
        `Per qualsiasi necessità restiamo a vostra disposizione.`,
        ``,
        `Cordiali saluti,`,
        azienda || `Lo staff`,
      ].filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
    });
  }, [aperto, fattura, etichetta, nomeAzienda]);

  const stampaPdf = async () => {
    if (stampa||(billing.scoped&&!billing.export)) return;
    // L'apertura deve appartenere al clic: dopo l'attesa Safari può bloccarla.
    const finestra = window.open("", "_blank");
    if (!finestra) {
      toast.error(t("PDF non preparato"), { description: t("Abilita i popup per questo sito nelle impostazioni del browser e riprova.") });
      return;
    }
    finestra.opener = null;
    setStampa(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-invoice-pdf", { body: { invoice_id: fattura.id } });
      if (error) throw error;
      const html = data?.html;
      if (!html) throw new Error("Il PDF è arrivato vuoto");
      if (finestra.closed) return;
      finestra.document.write(html);
      finestra.document.close();
      setTimeout(() => { if (!finestra.closed) finestra.print(); }, 500);
    } catch (e) {
      if (!finestra.closed) finestra.close();
      toast.error(t("PDF non preparato"), { description: messaggioErrore(e) });
    } finally {
      setStampa(false);
    }
  };

  const invia = async () => {
    if (!canSend) return;
    if (!destinatario) { toast.error(t("Inserisci un indirizzo email")); return; }
    setInvio(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-invoice-email", {
        body: { invoice_id: fattura.id, to_email: destinatario, subject: oggetto || undefined, message: messaggio || undefined },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(t("Email inviata"), { description: t("{etichetta} inviata a {destinatario}", { etichetta: t(etichetta), destinatario }) });
      setAperto(false);
      setMessaggio("");
    } catch (e) {
      toast.error(t("Email non inviata"), { description: messaggioErrore(e) });
    } finally {
      setInvio(false);
    }
  };

  return (
    <>
      {/* Il PDF resta accessibile anche dal dettaglio degli incassi su telefono. */}
      <Button size="sm" variant="secondary" className="gap-1.5" disabled={stampa||(billing.scoped&&!billing.export)} onClick={() => void stampaPdf()}>
        {stampa ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}{t("Stampa PDF")}
      </Button>
      <Button size="sm" variant="secondary" className="gap-1.5" disabled={!canPrepare} onClick={() => setAperto(true)}>
        <Mail className="h-4 w-4" />{t("Invia per e-mail")}
      </Button>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Invia {etichetta} per e-mail", { etichetta: t(etichetta).toLowerCase() })}</DialogTitle>
            <DialogDescription className="max-sm:sr-only">{t("Il cliente riceve il documento in PDF, allegato, con il riepilogo nel testo.")}</DialogDescription>
          </DialogHeader>
          {/* Le email già partite per questa fattura: a chi, quando, con quale allegato. */}
          <StoricoEmailDocumento id={fattura.id} importata />
          {/* Le fatture dello storico (ricostruite dalla contabilità del gestionale di
              prima) non hanno righe: al cliente arriverebbe un documento col solo totale. */}
          {senzaRighe && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300">
              <span>
                {t("Questo documento viene dallo storico e non ha il dettaglio delle righe: il cliente riceverà la causale e il totale, con l'avviso che l'originale è quello emesso allora. Se ti serve il documento completo, recupera l'originale dal gestionale di prima o dal Cassetto SDI.")}
              </span>
            </div>
          )}
          <div className="space-y-4 py-2 max-sm:space-y-3 max-sm:py-0">
            <div>
              <Label>{t("Email destinatario *")}</Label>
              <Input disabled={!canPrepare} type="email" value={destinatario} onChange={(e) => setDestinatario(e.target.value)} placeholder="cliente@esempio.it" />
            </div>
            <div>
              <Label>{t("Oggetto")}</Label>
              <Input disabled={!canPrepare} value={oggetto} onChange={(e) => setOggetto(e.target.value)} />
            </div>
            <div>
              <Label>{t("Messaggio")}</Label>
              <TestoCheCresce disabled={!canPrepare} value={messaggio} onChange={(e) => setMessaggio(e.target.value)} minRighe={isMobile ? 6 : 9} maxAltezza={480} />
              <p className="mt-1 text-xs text-muted-foreground max-sm:hidden">{t("Il riepilogo del documento (righe e totali) viene aggiunto sotto il messaggio.")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAperto(false)} className="max-sm:hidden">{t("Annulla")}</Button>
            <Button onClick={() => void invia()} disabled={!canSend || invio || !destinatario}>
              {invio ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}{t("Invia")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

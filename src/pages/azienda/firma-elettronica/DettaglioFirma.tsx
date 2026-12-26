import { useQuery } from "@tanstack/react-query";
import { Copy, Download, ExternalLink, FileText, Loader2, Mail, MessageCircle, RotateCcw, Tablet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { giorniAllaScadenza } from "@/lib/fea/paginaFirma";
import { quantoMancaTradotto } from "@/lib/fea/testiFirma";
import { formatFirmaDate, isFirmaExpired } from "@/lib/fea/firmaElettronicaHub";
import { EVENTI_FIRMA, giorniDa, storiaCompatta, testoSollecito } from "@/lib/fea/storiaFirma";
import { linkWhatsAppConTesto } from "@/lib/orders/salInvioLink";
import type { SignatureRequestRow } from "./index";

interface Props {
  companyId: string;
  riga: SignatureRequestRow;
  /** Lo stato di adesso: una richiesta aperta col link scaduto qui è già «expired». */
  stato: string;
  etichetta: (stato: string) => { label: string; className: string };
  scaricoInCorso: boolean;
  onScarica: () => void;
  puoScaricare?: boolean;
  onCopiaLink: () => void;
  onApriDocumento: (url: string) => void;
  /** Solo quando il modulo si può rimandare in firma da qui. */
  onNuovaRichiesta?: () => void;
  onChiudi: () => void;
}

/** Una richiesta di firma: cosa sta succedendo, cosa si può fare, la storia e i dati. In quest'ordine. */
export function DettaglioFirma({ companyId, riga, stato, etichetta, scaricoInCorso, onScarica, puoScaricare = true, onCopiaLink, onApriDocumento, onNuovaRichiesta, onChiudi }: Props) {
  const t = useT();
  const { user } = useAuth();
  const fea = riga.source_kind === "fea";
  const storico = useQuery({
    queryKey: ["firma-storico", companyId, riga.id],
    enabled: fea,
    queryFn: async () => {
      const { data, error } = await supabase.from("fea_audit_log").select("id, evento, created_at")
        .eq("company_id", companyId).eq("request_id", riga.id).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const altro = useQuery({
    queryKey: ["firma-dettaglio", companyId, user?.id, riga.id],
    enabled: fea,
    queryFn: async () => {
      const { data, error } = await supabase.from("signature_requests").select("signer_phone, rifiuto_motivo, refused_at, codice_verifica")
        .eq("company_id", companyId).eq("id", riga.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const gruppo = useQuery({
    queryKey: ["firma-gruppo", companyId, user?.id, riga.gruppo_firma_id],
    enabled: !!riga.gruppo_firma_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("signature_requests")
        .select("id, signer_name, ordine_firmatario, status, expires_at")
        .eq("company_id", companyId).eq("gruppo_firma_id", riga.gruppo_firma_id!).order("ordine_firmatario");
      if (error) throw error;
      return data;
    },
  });

  const aperta = stato === "pending" || stato === "otp_verified";
  const cfg = etichetta(stato);
  const nome = riga.signer_name || t("Il firmatario");
  const eventi = storico.data ?? [];
  const ultimoInvio = eventi.filter((e) => e.evento === "link_inviato").at(-1)?.created_at ?? riga.sent_at ?? riga.created_at;
  const attesa = giorniDa(ultimoInvio) ?? 0;
  const haAperto = eventi.some((e) => e.evento === "link_aperto" || e.evento === "documento_visualizzato");
  const manca = quantoMancaTradotto(t, giorniAllaScadenza(riga.expires_at));
  const documento = riga.documento_label || "Documento";
  const link = riga.firma_url ? new URL(riga.firma_url, window.location.origin).href : "";
  const messaggio = testoSollecito({ nome: riga.signer_name, documento, link, scadenza: riga.expires_at });
  const whatsapp = linkWhatsAppConTesto(altro.data?.signer_phone, messaggio);
  const daRifare = stato === "expired" || stato === "refused";

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onChiudi(); }}>
      <DialogContent className="flex max-h-[88dvh] min-w-0 flex-col gap-0 overflow-y-auto p-0 [overflow-wrap:anywhere] sm:max-w-xl">
        <header className="space-y-2 border-b px-5 py-4 pr-12">
          <DialogTitle className="text-lg leading-snug">{documento}</DialogTitle>
          <Badge className={cfg.className}>{t(cfg.label)}</Badge>
          <DialogDescription className="text-sm text-foreground">
            {aperta ? <>
              {attesa === 0 ? t("{nome} deve ancora firmare. Inviata oggi.", { nome }) : attesa === 1 ? t("{nome} deve ancora firmare. Aspetta da ieri.", { nome }) : t("{nome} deve ancora firmare. Aspetta da {n} giorni.", { nome, n: attesa })}
              {fea && storico.data && <> {haAperto ? t("Ha aperto il link.") : t("Non ha ancora aperto il link.")}</>}
            </> : stato === "signed" ? t("{nome} ha firmato il {data}.", { nome, data: formatFirmaDate(riga.signed_at, "dd MMM yyyy HH:mm") })
              : stato === "refused" ? t("{nome} ha rifiutato il documento.", { nome })
              : stato === "expired" ? t("{nome} non ha firmato in tempo: il link non funziona più.", { nome })
              : t("La richiesta è stata annullata: il link non funziona più.")}
          </DialogDescription>
          {altro.data?.rifiuto_motivo && <p className="border-l-2 border-red-500 pl-3 text-sm">
            <span className="block text-xs font-medium text-red-700 dark:text-red-300">{t("Motivo del rifiuto")}</span>{altro.data.rifiuto_motivo}
          </p>}
          <div className="flex flex-wrap gap-2 pt-2">
            {stato === "signed" && fea && <Button disabled={scaricoInCorso || !puoScaricare} onClick={onScarica}>
              {scaricoInCorso ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Download className="mr-2 size-4" />}{t("Scarica PDF firmato")}</Button>}
            {aperta && link && <>
              {riga.signer_email && <Button asChild><a href={`mailto:${encodeURIComponent(riga.signer_email)}?subject=${encodeURIComponent(`Promemoria firma · ${documento}`)}&body=${encodeURIComponent(messaggio)}`}><Mail className="mr-2 size-4" />{t("Sollecita via email")}</a></Button>}
              {whatsapp && <Button variant="outline" asChild><a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 size-4" />{t("Sollecita su WhatsApp")}</a></Button>}
              <Button variant="outline" onClick={onCopiaLink}><Copy className="mr-2 size-4" />{t("Copia link firma")}</Button>
              <Button variant="outline" asChild><a href={link} target="_blank" rel="noreferrer"><Tablet className="mr-2 size-4" />{t("Fai firmare qui")}</a></Button>
            </>}
            {daRifare && onNuovaRichiesta && <Button onClick={onNuovaRichiesta}><RotateCcw className="mr-2 size-4" />{t("Prepara nuova richiesta")}</Button>}
            {riga.documento_url && <Button variant={daRifare && !onNuovaRichiesta ? "default" : "outline"} onClick={() => onApriDocumento(riga.documento_url!)}>
              <FileText className="mr-2 size-4" />{daRifare ? t("Prepara nuova richiesta dal documento") : t("Apri documento")}</Button>}
          </div>
          {aperta && link && <p className="text-xs text-muted-foreground">{t("«Fai firmare qui»: il cliente è con te e firma su questo schermo, col codice che riceve lui.")}</p>}
        </header>

        {riga.gruppo_firma_id && <section className="border-b px-5 py-4 text-sm">
          <h3 className="font-semibold">{t("Firmatari")} · {gruppo.data ? gruppo.data.filter((r) => r.status === "signed").length : "—"}/{riga.firmatari_richiesti}</h3>
          {gruppo.isError ? <Button variant="ghost" onClick={() => void gruppo.refetch()}>{t("Riprova")}</Button> :
            <ol>{gruppo.data?.map((r) => <li key={r.id} className="mt-2 flex items-center justify-between gap-2">
              <span>{r.ordine_firmatario}. {r.signer_name}</span>
              <span className="text-muted-foreground">{t(etichetta(["pending", "otp_verified"].includes(r.status) && isFirmaExpired(r.expires_at, r.status) ? "expired" : r.status).label)}</span>
            </li>)}</ol>}
        </section>}

        {fea && <section className="border-b px-5 py-4 text-sm">
          <h3 className="mb-2 font-semibold">{t("Cronologia")}</h3>
          {storico.isLoading ? t("Caricamento…") : storico.isError ? <Button variant="outline" size="sm" onClick={() => void storico.refetch()}>{t("Cronologia non disponibile.")} {t("Riprova")}</Button>
            : !eventi.length ? <p className="text-muted-foreground">{t("Nessun evento registrato.")}</p> : <ol>
              {storiaCompatta(eventi).map((e, i, tutti) => {
                const voce = EVENTI_FIRMA[e.evento];
                return <li key={e.id} className="relative flex gap-3 pb-3 last:pb-0">
                  {i < tutti.length - 1 && <span aria-hidden="true" className="absolute left-[5px] top-4 h-full w-px bg-border" />}
                  <span aria-hidden="true" className={cn("mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-background", voce?.tono === "ok" ? "bg-emerald-600" : voce?.tono === "errore" ? "bg-red-600" : "bg-slate-400")} />
                  <span className="min-w-0 flex-1">{voce ? t(voce.testo) : e.evento.replaceAll("_", " ")}{e.volte > 1 && <span className="text-muted-foreground"> · {t("{n} volte", { n: e.volte })}</span>}</span>
                  <time className="shrink-0 tabular-nums text-muted-foreground" dateTime={e.created_at}>{formatFirmaDate(e.created_at, "dd MMM, HH:mm")}</time>
                </li>;
              })}
            </ol>}
        </section>}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 py-4 text-sm [&>dt]:text-muted-foreground">
          <dt>{t("Email")}</dt><dd>{riga.signer_email || "—"}</dd>
          {altro.data?.signer_phone && <><dt>{t("Telefono")}</dt><dd>{altro.data.signer_phone}</dd></>}
          <dt>{t("Creata il")}</dt><dd>{formatFirmaDate(riga.created_at, "dd MMM yyyy HH:mm")}</dd>
          <dt>{t("Scadenza")}</dt><dd>{formatFirmaDate(riga.expires_at, "dd MMM yyyy HH:mm")}{aperta && manca ? <span className="text-orange-700 dark:text-orange-300"> · {manca}</span> : null}</dd>
          <dt>{t("Metodo")}</dt><dd>{riga.metodo_firma === "FEA OTP" ? t("Firma con codice") : t(riga.metodo_firma)}</dd>
          {altro.data?.codice_verifica && <><dt>{t("Codice di verifica")}</dt><dd>{altro.data.codice_verifica}{" "}
            <a className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-300" href={`/verifica-firma?codice=${encodeURIComponent(altro.data.codice_verifica)}`} target="_blank" rel="noreferrer">{t("Verifica")}<ExternalLink className="size-3" /></a></dd></>}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

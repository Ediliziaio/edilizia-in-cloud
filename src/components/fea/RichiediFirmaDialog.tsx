import { useId, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, FileSignature, Loader2, MessageCircle, Send } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CosaRiceve, ErroreCampo } from "@/components/fea/CosaRiceve";
import { linkWhatsAppConTesto } from "@/lib/orders/salInvioLink";
import { useRichiediFirma, type RichiediFirmaInput } from "@/hooks/useRichiediFirma";
import {
  clampSignatureExpiryDays,
  erroreEmail,
  erroreTelefono,
  validateRichiediFirmaForm,
} from "@/lib/fea/richiediFirmaValidation";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tipo_documento: "order" | "quote" | "sessione" | "odv";
  documento_id: string;
  documento_titolo?: string;
  default_email?: string;
  default_nome?: string;
  default_telefono?: string;
  anteprima?: string;
  pdf_missing?: boolean; // se true, avvisa che il PDF non è ancora pronto
}

export function RichiediFirmaDialog(props: Props) {
  return props.open ? <ModuloFirma key={props.tipo_documento + props.documento_id} {...props} /> : null;
}

function ModuloFirma({
  open, onOpenChange, tipo_documento, documento_id, documento_titolo,
  anteprima, default_email = "", default_nome = "", default_telefono = "", pdf_missing = false,
}: Props) {
  const t = useT();
  const prefisso = useId();
  const [conferma, setConferma] = useState(false);
  const [email, setEmail] = useState(default_email);
  const [nome, setNome] = useState(default_nome);
  const [telefono, setTelefono] = useState(default_telefono);
  // Un errore si mostra quando si esce dal campo o si prova ad andare avanti, non mentre si scrive.
  const [toccati, setToccati] = useState<ReadonlySet<"email" | "nome" | "telefono">>(new Set());
  const tocca = (...campi: Array<"email" | "nome" | "telefono">) => setToccati((prima) => new Set([...prima, ...campi]));
  const errori = { email: erroreEmail(email), nome: nome.trim() ? null : "Scrivi chi deve firmare.", telefono: erroreTelefono(telefono) };
  const errore = (campo: keyof typeof errori) => (toccati.has(campo) && errori[campo] ? t(errori[campo]) : null);
  const [tipoFirmatario, setTipoFirmatario] = useState<"b2b" | "b2c">("b2c");
  const [scadenzaGiorni, setScadenzaGiorni] = useState<number>(14);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{ link: string; token: string; otpSent: boolean } | null>(null);
  // Guard locale contro il doppio click su "Invia richiesta firma"
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { mutate: richiedi, isPending } = useRichiediFirma();

  const submit = () => {
    if (isSubmitting || isPending) return; // già in corso: ignora il doppio click
    const sbagliato = (["nome", "email", "telefono"] as const).find((campo) => errori[campo]);
    if (sbagliato) {
      tocca("nome", "email", "telefono");
      document.getElementById(`${prefisso}-${sbagliato}`)?.focus();
      return;
    }
    setIsSubmitting(true);

    const validation = validateRichiediFirmaForm({
      email,
      nome,
      documentoId: documento_id,
      scadenzaGiorni,
      pdfMissing: pdf_missing,
    });

    if (validation.ok === false) {
      toast.error(t(validation.error));
      setIsSubmitting(false);
      return;
    }

    setEmail(validation.payload.signer_email);
    setNome(validation.payload.signer_name);
    setScadenzaGiorni(validation.payload.scadenza_giorni);

    if (!conferma) {
      setIsSubmitting(false);
      setConferma(true);
      return;
    }
    const payload: RichiediFirmaInput = {
      tipo_documento,
      documento_id: validation.payload.documento_id,
      tipo_firmatario: tipoFirmatario,
      signer_email: validation.payload.signer_email,
      signer_name: validation.payload.signer_name,
      signer_phone: telefono.trim() || undefined,
      scadenza_giorni: validation.payload.scadenza_giorni,
    };
    richiedi(payload, {
      onSuccess: (res) => {
        setResult({ link: res.firma_link, token: res.token, otpSent: res.otp_inviato });
        toast.success(
          res.otp_inviato
            ? t("Richiesta di firma inviata per email")
            : t("Richiesta creata. Copia il link e invia al firmatario."),
        );
      },
      onSettled: () => setIsSubmitting(false),
    });
  };

  const copyLink = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success(t("Link copiato negli appunti"));
    } catch {
      toast.error(t("Non riesco a copiare il link. Selezionalo e copialo manualmente."));
    }
  };

  const whatsapp = result && linkWhatsAppConTesto(telefono, `Buongiorno ${nome.trim()},\n\npuò leggere e firmare il documento${documento_titolo ? ` «${documento_titolo}»` : ""} da qui:\n${result.link}\n\nIl link vale ${scadenzaGiorni} giorni. Grazie.`);

  return (
    <Dialog open={open} onOpenChange={v => { if (!isPending && !isSubmitting) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSignature className="h-5 w-5 text-orange-500" />
            {t("Richiedi firma elettronica")}
          </DialogTitle>
          <DialogDescription>
            {documento_titolo ? t("Documento: \"{documento_titolo}\"", { documento_titolo: String(documento_titolo ?? "") }) : t("Compila i dati del firmatario.")}
          </DialogDescription>
        </DialogHeader>

        {pdf_missing && !result && (
          <p role="alert" className="flex items-start gap-2 text-sm text-orange-800 dark:text-orange-300">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t("Il PDF del documento non è ancora stato generato. Generalo prima di inviare la richiesta.")}
          </p>
        )}

        {!result && conferma ? (
          <div className="space-y-4">
            <section aria-live="polite" className="text-sm">
              <h3 className="mb-2 font-semibold">{t("Controlla i dati")}</h3>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&>dt]:text-muted-foreground">
                <dt>{t("Firmatario")}</dt><dd className="font-medium">{nome}</dd>
                <dt>{t("Email")}</dt><dd>{email}</dd>
                {telefono.trim() && <><dt>{t("Cellulare")}</dt><dd>{telefono}</dd></>}
                <dt>{t("Firma come")}</dt><dd>{tipoFirmatario === "b2b" ? t("Azienda") : t("Privato")}</dd>
                <dt>{t("Scadenza")}</dt><dd>{scadenzaGiorni} {t("giorni")}</dd>
              </dl>
            </section>
            <div className="border-t pt-4"><CosaRiceve telefono={telefono} /></div>
            {anteprima && <Button asChild variant="outline" className="w-full"><a target="_blank" rel="noopener noreferrer" href={anteprima}><ExternalLink className="mr-2 size-4" />{t("Apri il documento che riceverà")}</a></Button>}
          </div>
        ) : !result ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label id={prefisso + "-tipo"}>{t("Chi firma")}</Label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby={prefisso + "-tipo"}>
                {(["b2c", "b2b"] as const).map((v) => (
                  <Button key={v} type="button" role="radio" aria-checked={tipoFirmatario === v} className="min-h-10"
                    variant={tipoFirmatario === v ? "scelta" : "outline"} onClick={() => setTipoFirmatario(v)}>
                    {v === "b2c" ? t("Privato") : t("Azienda")}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {tipoFirmatario === "b2c" ? t("Nella stessa spunta accetta anche il diritto di recesso di 14 giorni.") : t("Un'azienda non ha il recesso di 14 giorni: non lo vedrà.")}
              </p>
            </div>
            <div>
              <Label htmlFor={prefisso + "-nome"}>{t("Nome e cognome *")}</Label>
              <Input id={prefisso + "-nome"} value={nome} autoComplete="off" className="mt-1"
                aria-invalid={!!errore("nome")} aria-describedby={prefisso + "-nome-errore"}
                onChange={(e) => setNome(e.target.value)} onBlur={() => tocca("nome")} placeholder="Mario Rossi" />
              <ErroreCampo id={prefisso + "-nome-errore"}>{errore("nome")}</ErroreCampo>
            </div>
            <div>
              <Label htmlFor={prefisso + "-email"}>{t("Email firmatario *")}</Label>
              <Input id={prefisso + "-email"} type="email" value={email} autoComplete="off" className="mt-1"
                aria-invalid={!!errore("email")} aria-describedby={prefisso + "-email-errore"}
                onChange={(e) => setEmail(e.target.value)} onBlur={() => tocca("email")} placeholder="cliente@esempio.it" />
              <ErroreCampo id={prefisso + "-email-errore"}>{errore("email")}</ErroreCampo>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
              <div>
                <Label htmlFor={prefisso + "-telefono"}>{t("Cellulare (opzionale)")}</Label>
                <Input id={prefisso + "-telefono"} type="tel" inputMode="tel" value={telefono} autoComplete="off" className="mt-1"
                  aria-invalid={!!errore("telefono")} aria-describedby={prefisso + "-telefono-errore"}
                  onChange={(e) => setTelefono(e.target.value)} onBlur={() => tocca("telefono")} placeholder="333 123 4567" />
                <ErroreCampo id={prefisso + "-telefono-errore"}>{errore("telefono")}</ErroreCampo>
              </div>
              <div>
                <Label htmlFor={prefisso + "-giorni"}>{t("Scade tra (giorni)")}</Label>
                <Input id={prefisso + "-giorni"} type="number" min="1" max="60" className="mt-1" value={scadenzaGiorni}
                  onChange={(e) => setScadenzaGiorni(clampSignatureExpiryDays(e.target.value))} />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div role="status" className="flex items-start gap-3 text-sm">
              {result.otpSent ? <CheckCircle2 className="size-6 shrink-0 text-emerald-600" aria-hidden="true" /> : <AlertTriangle className="size-6 shrink-0 text-orange-600" aria-hidden="true" />}
              <p>
                {result.otpSent ? <><strong className="block">{t("Richiesta inviata")}</strong>{t("Email con il link inviata a {email}.", { email })} {t("La trovi nell'Archivio firme: lì vedi quando la apre e quando firma.")}</>
                  : <><strong className="block">{t("L'email non è partita")}</strong>{t("La richiesta è pronta: copia il link e mandalo tu al firmatario.")}</>}
              </p>
            </div>
            <div>
              <Label htmlFor={prefisso + "-link"} className="text-xs">{t("Link firma (condividilo con il cliente)")}</Label>
              <div className="mt-1 flex items-center gap-2">
                <Input id={prefisso + "-link"} value={result.link} readOnly className="font-mono text-xs" />
                <Button variant="outline" size="icon" className="shrink-0" aria-label={t("Copia link firma")} onClick={copyLink}>
                  {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                </Button>
                <Button variant="outline" size="icon" className="shrink-0" asChild>
                  <a href={result.link} target="_blank" rel="noreferrer" aria-label={t("Apri link firma")}><ExternalLink className="h-4 w-4" /></a>
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t("Scade tra {scadenzaGiorni} giorni. Il codice di 6 cifre arriva quando il firmatario lo chiede e vale 10 minuti.", { scadenzaGiorni: String(scadenzaGiorni ?? "") })}</p>
            </div>
            {whatsapp && <Button variant="outline" className="w-full" asChild><a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 size-4" />{t("Manda il link su WhatsApp")}</a></Button>}
          </div>
        )}

        <DialogFooter>
          {!result ? (
            <>
              <Button variant="outline" disabled={isPending || isSubmitting} onClick={() => conferma ? setConferma(false) : onOpenChange(false)}>{conferma ? t("Modifica") : t("Annulla")}</Button>
              <Button onClick={submit} disabled={isPending || isSubmitting || pdf_missing}>
                {isPending || isSubmitting ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{t("Invio...")}</>
                ) : pdf_missing ? (
                  t("Genera PDF prima")
                ) : (
                  conferma ? <><Send className="h-4 w-4 mr-2" />{t("Invia richiesta firma")}</> : t("Controlla i dati")
                )}
              </Button>
            </>
          ) : (
            <Button onClick={() => onOpenChange(false)}>{t("Chiudi")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

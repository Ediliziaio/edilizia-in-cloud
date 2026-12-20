import { useId, useState } from "react";
import { toast } from "sonner";
import { Copy, Check, Send, FileSignature, Loader2, ExternalLink } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useRichiediFirma, type RichiediFirmaInput } from "@/hooks/useRichiediFirma";
import {
  clampSignatureExpiryDays,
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
  anteprima?: string;
  pdf_missing?: boolean; // se true, avvisa che il PDF non è ancora pronto
}

export function RichiediFirmaDialog(props: Props) {
  return props.open ? <ModuloFirma key={props.tipo_documento + props.documento_id} {...props} /> : null;
}

function ModuloFirma({
  open, onOpenChange, tipo_documento, documento_id, documento_titolo,
  anteprima, default_email = "", default_nome = "", pdf_missing = false,
}: Props) {
  const t = useT();
  const prefisso = useId();
  const [conferma, setConferma] = useState(false);
  const [email, setEmail] = useState(default_email);
  const [nome, setNome] = useState(default_nome);
  const [tipoFirmatario, setTipoFirmatario] = useState<"b2b" | "b2c">("b2c");
  const [scadenzaGiorni, setScadenzaGiorni] = useState<number>(14);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{ link: string; token: string; otpSent: boolean } | null>(null);
  // Guard locale contro il doppio click su "Invia richiesta firma"
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { mutate: richiedi, isPending } = useRichiediFirma();

  const submit = () => {
    if (isSubmitting || isPending) return; // già in corso: ignora il doppio click
    setIsSubmitting(true);

    const validation = validateRichiediFirmaForm({
      email,
      nome,
      documentoId: documento_id,
      scadenzaGiorni,
      pdfMissing: pdf_missing,
    });

    if (validation.ok === false) {
      toast.error(validation.error);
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
          <Alert className="border-yellow-500/50 bg-yellow-50 dark:bg-yellow-950/20">
            <AlertDescription className="text-sm text-yellow-900 dark:text-yellow-200">
              {t("⚠️ Il PDF del documento non è ancora stato generato. Generalo prima di inviare la richiesta.")}
            </AlertDescription>
          </Alert>
        )}

        {anteprima && !result && <Button asChild size="sm" variant="outline"><a target="_blank" rel="noopener noreferrer" href={anteprima}><ExternalLink className="mr-2 h-4 w-4"/>{t("Anteprima PDF")}</a></Button>}
        {!result && conferma ? (
          <section aria-live="polite" className="rounded-lg border bg-muted/30 p-4 text-sm">
            <h3 className="mb-3 font-semibold">{t("Controlla i dati")}</h3>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
              <dt>{t("Firmatario")}</dt><dd className="font-medium">{nome}</dd>
              <dt>{t("Email")}</dt><dd>{email}</dd>
              <dt>{t("Tipo firmatario")}</dt><dd>{tipoFirmatario === "b2b" ? t("B2B (azienda)") : t("B2C (consumatore)")}</dd>
              <dt>{t("Scadenza")}</dt><dd>{scadenzaGiorni} {t("giorni")}</dd>
            </dl>
          </section>
        ) : !result ? (
          <div className="space-y-3">
            <div>
              <Label htmlFor={prefisso + "-email"}>{t("Email firmatario *")}</Label>
              <Input id={prefisso + "-email"}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@esempio.it"
              />
            </div>
            <div>
              <Label htmlFor={prefisso + "-nome"}>{t("Nome e cognome *")}</Label>
              <Input id={prefisso + "-nome"}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Mario Rossi"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={prefisso + "-tipo"}>{t("Tipo firmatario")}</Label>
                <Select value={tipoFirmatario} onValueChange={(v) => setTipoFirmatario(v as "b2b" | "b2c")}>
                  <SelectTrigger id={prefisso + "-tipo"}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="b2c">{t("B2C (consumatore)")}</SelectItem>
                    <SelectItem value="b2b">{t("B2B (azienda)")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor={prefisso + "-giorni"}>{t("Scadenza link (giorni)")}</Label>
                <Input id={prefisso + "-giorni"}
                  type="number"
                  min="1"
                  max="60"
                  value={scadenzaGiorni}
                  onChange={(e) => setScadenzaGiorni(clampSignatureExpiryDays(e.target.value))}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Privato: oltre al codice accetta il diritto di recesso e le clausole da approvare a parte. Azienda: inserisce il codice e firma.")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <Alert className="border-green-500/50 bg-green-50 dark:bg-green-950/20">
              <AlertDescription className="text-sm">
                {result.otpSent ? (
                  <>{t("✅ Richiesta inviata con successo.")}
                    <br />{t("Email con il link inviata a {email}.", { email: String(email ?? "") })}
                    <br />{t("Il firmatario può cliccare il link e firmare.")}
                  </>
                ) : (
                  <>
                    {t("✅ Richiesta creata, ma l'email non è partita: copia il link e mandalo tu al firmatario.")}
                  </>
                )}
              </AlertDescription>
            </Alert>

            <div>
              <Label className="text-xs">{t("Link firma (condividilo con il cliente)")}</Label>
              <div className="flex items-center gap-2 mt-1">
                <Input value={result.link} readOnly className="font-mono text-xs" />
                <Button variant="outline" size="icon" onClick={copyLink}>
                  {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                </Button>
                <Button variant="outline" size="icon" asChild>
                  <a href={result.link} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-1">{t("Scade tra {scadenzaGiorni} giorni. Il codice di 6 cifre arriva quando il firmatario lo chiede e vale 10 minuti.", { scadenzaGiorni: String(scadenzaGiorni ?? "") })}</p>
            </div>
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

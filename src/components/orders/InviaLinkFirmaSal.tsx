// Il SAL in firma elettronica avanzata (codice di verifica), e come far arrivare il link al committente.
// Prima si scrivono nome ed email di chi firma (il codice parte lì), poi si crea il link.
// Un'unica finestra per i SAL di commessa e per quelli di contratto. L'email si scrive nel
// compositore dell'app (lo stesso degli ordini d'acquisto): oggetto, corpo con il riepilogo e il
// pulsante «Leggi e approva» arrivano già pronti, ma si possono cambiare, scegliere un modello,
// la casella mittente, allegare altro. Niente parte da solo: l'email parte solo da lì, e finisce nel
// diario della commessa. WhatsApp si apre col testo pronto e il messaggio lo manda la persona.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, Copy, FileSignature, Loader2, Mail, MessageCircle } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { buildSalEmailBody, buildSalEmailSubject, type SalEmailDati } from "@/lib/orders/salEmail";
import { emailValida, leggiContattoSal, linkWhatsAppConTesto, testoInvitoFirma } from "@/lib/orders/salInvioLink";
import { creaLinkFirmaSal } from "@/lib/orders/salFirmaFea";
import { EmailComposeDialog, type ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** I numeri del SAL che l'email riassume: tutti facoltativi, senza il riquadro sparisce. */
export type RiepilogoSalLink = Pick<
  SalEmailDati,
  "periodo" | "aTuttoIlSal" | "lavoriDelSal" | "ritenuta" | "ritenutaPct" | "anticipazione" | "netto"
>;

/** Il SAL da mandare in firma: il link lo crea la finestra, dopo aver chiesto chi firma. */
export interface RichiestaFirmaSal {
  salId: string;
  numeroSal: number;
  riepilogo?: RiepilogoSalLink;
}

interface Props {
  richiesta: RichiestaFirmaSal | null;
  onClose: () => void;
  orderId: string;
  companyId: string;
  /** Dopo l'invio dell'email dal compositore. */
  onEmailInviata?: () => void;
}

export function InviaLinkFirmaSal({ richiesta, onClose, orderId, companyId, onEmailInviata }: Props) {
  const tr = useT();
  const contatto = useQuery({
    queryKey: ["sal-contatto-committente", companyId, orderId],
    queryFn: () => leggiContattoSal(companyId, orderId),
    enabled: !!richiesta,
    staleTime: 60_000,
  });

  // Il cellulare per WhatsApp si può correggere qui; l'email si sceglie nel compositore.
  const [telefonoScritto, setTelefonoScritto] = useState<string | null>(null);
  const [nomeScritto, setNomeScritto] = useState<string | null>(null);
  const [emailScritta, setEmailScritta] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [creazione, setCreazione] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [compositore, setCompositore] = useState<ComposeContext | null>(null);
  const [inviata, setInviata] = useState(false);
  const telefono = telefonoScritto ?? contatto.data?.telefono ?? "";
  const nome = nomeScritto ?? contatto.data?.nome ?? "";
  const emailFirmatario = emailScritta ?? contatto.data?.email ?? "";
  const link = richiesta && url ? { url, numeroSal: richiesta.numeroSal, riepilogo: richiesta.riepilogo } : null;
  const puoCreare = nome.trim().length > 1 && emailValida(emailFirmatario) && !creazione && !contatto.isLoading;

  const crea = async () => {
    if (!richiesta || !puoCreare) return;
    setCreazione(true);
    setErrore(null);
    try {
      setUrl(await creaLinkFirmaSal({ salId: richiesta.salId, companyId, nome, email: emailFirmatario, telefono }));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : tr("Il link di firma non è stato creato. Riprova tra poco."));
    } finally {
      setCreazione(false);
    }
  };

  const chiudi = () => {
    setNomeScritto(null);
    setEmailScritta(null);
    setUrl(null);
    setErrore(null);
    setTelefonoScritto(null);
    setCompositore(null);
    setInviata(false);
    onClose();
  };

  const copia = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success(tr("Link copiato"));
    } catch {
      toast.error(tr("Copia non riuscita: seleziona e copia il link dal campo."));
    }
  };

  const c = contatto.data ?? { nome: "", email: null, telefono: null, commessa: "", azienda: "" };
  const datiEmail: SalEmailDati | null = useMemo(
    () => (link ? { numeroSal: link.numeroSal, link: link.url, committenteNome: nome || c.nome, aziendaNome: c.azienda, commessa: c.commessa, ...link.riepilogo } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [link, contatto.data],
  );

  const apriEmail = () => {
    if (!datiEmail) return;
    setCompositore({
      mode: "new",
      initialTo: emailValida(emailFirmatario) ? [emailFirmatario.trim()] : [],
      initialSubject: buildSalEmailSubject(datiEmail),
      initialBodyHtml: buildSalEmailBody(datiEmail),
    });
  };

  const testoWa = link ? testoInvitoFirma(c, link.numeroSal, link.url).testo : "";
  const linkWa = linkWhatsAppConTesto(telefono, testoWa);
  const pronto = !!link && !contatto.isLoading;
  const numero = richiesta?.numeroSal ?? "";
  const r = richiesta?.riepilogo;

  return (
    <>
      <Dialog open={!!richiesta && !compositore} onOpenChange={(open) => { if (!open) chiudi(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><FileSignature className="h-4 w-4" aria-hidden="true" /></span>
              {link ? tr("Link per il committente") : tr("Manda il SAL in firma")}
            </DialogTitle>
            <DialogDescription>
              {link
                ? tr("Il committente apre il link, legge il verbale del SAL n. {numero} e lo firma con un codice di verifica. Non è stata mandata nessuna email: parte solo quella che invii tu.", { numero })
                : tr("Il SAL n. {numero} si firma con un codice di verifica che il committente riceve via email. Scrivi chi firma.", { numero })}
            </DialogDescription>
          </DialogHeader>

          {r && (r.netto != null || r.lavoriDelSal != null) && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border bg-slate-50 p-3 text-sm">
              {r.lavoriDelSal != null && (
                <div>
                  <p className="text-xs text-muted-foreground">{tr("Lavori di questo SAL")}</p>
                  <p className="font-semibold tabular-nums">{formatCurrency(r.lavoriDelSal)}</p>
                </div>
              )}
              {r.netto != null && (
                <div>
                  <p className="text-xs text-muted-foreground">{tr("Netto da liquidare")}</p>
                  <p className="font-semibold tabular-nums text-blue-700">{formatCurrency(r.netto)}</p>
                </div>
              )}
            </div>
          )}

          {!link && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="sal-firma-nome">{tr("Nome di chi firma")}</Label>
                <Input id="sal-firma-nome" value={nome} onChange={(e) => setNomeScritto(e.target.value)} autoComplete="off" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sal-firma-email">{tr("Email di chi firma")}</Label>
                <Input id="sal-firma-email" type="email" value={emailFirmatario} onChange={(e) => setEmailScritta(e.target.value)} placeholder="nome@azienda.it" autoComplete="off" />
                <p className="text-xs text-muted-foreground">{tr("Il codice di verifica arriva a questo indirizzo: deve essere di chi firma.")}</p>
              </div>
              {errore && <p className="text-xs text-red-700" role="alert">{errore}</p>}
              <div className="flex justify-end">
                <Button type="button" onClick={() => void crea()} disabled={!puoCreare}>
                  {creazione ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <FileSignature className="mr-1.5 h-4 w-4" aria-hidden="true" />}
                  {tr("Crea il link di firma")}
                </Button>
              </div>
            </div>
          )}

          {link && <div className="space-y-1.5">
            <Label htmlFor="sal-link-url">{tr("Link per firmare il SAL")}</Label>
            <div className="flex gap-2">
              <Input id="sal-link-url" readOnly value={link?.url ?? ""} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1" />
              <Button type="button" variant="outline" onClick={() => void copia()}>
                <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {tr("Copia link")}
              </Button>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              {tr("Vale 14 giorni. Il committente non deve registrarsi: firma con il codice che riceve via email.")}
            </p>
          </div>}

          {!link ? null : !pronto ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {tr("Cerco i contatti del committente…")}
            </p>
          ) : (
            <div className="space-y-3 border-t pt-3">
              {contatto.isError && (
                <p className="text-xs text-amber-700">{tr("Non riesco a leggere i contatti del committente: scrivili tu.")}</p>
              )}
              {inviata && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-700" role="status">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {tr("Email inviata. La trovi nel diario della commessa.")}
                </p>
              )}
              <div className="space-y-1">
                <Label htmlFor="sal-invio-telefono">{tr("Cellulare per WhatsApp")}</Label>
                <Input id="sal-invio-telefono" type="tel" value={telefono} onChange={(e) => setTelefonoScritto(e.target.value)} placeholder="+39 …" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {tr("Email di chi firma: {email}", { email: emailFirmatario })}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  {linkWa ? (
                    <Button type="button" variant="outline" asChild>
                      <a href={linkWa} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                        {tr("Apri WhatsApp")}
                      </a>
                    </Button>
                  ) : (
                    <Button type="button" variant="outline" disabled title={tr("Scrivi il cellulare del committente")}>
                      <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      {tr("Apri WhatsApp")}
                    </Button>
                  )}
                  <Button type="button" onClick={apriEmail}>
                    <Mail className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    {inviata ? tr("Scrivi un'altra email") : tr("Scrivi l'email")}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {compositore && (
        <EmailComposeDialog
          open
          onOpenChange={(open) => { if (!open) setCompositore(null); }}
          context={compositore}
          orderId={orderId}
          onSent={() => {
            setInviata(true);
            setCompositore(null);
            onEmailInviata?.();
          }}
        />
      )}
    </>
  );
}

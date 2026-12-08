// Il link di firma del SAL, e come farlo arrivare al committente (08/12/2026).
// Destinatario e testo sono proposti dalla scheda cliente e dalla commessa: chi manda li rilegge
// e li cambia. Niente parte da solo: l'email parte solo con «Invia email», WhatsApp si apre col
// testo pronto e il messaggio lo manda la persona dal proprio telefono o computer.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Mail, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErroreCompleto } from "@/lib/messaggioErrore";
import { emailValida, leggiContattoSal, linkWhatsAppConTesto, testoInvitoFirma } from "@/lib/orders/salInvioLink";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface LinkFirmaSal {
  url: string;
  numeroSal: number;
}

interface Props {
  link: LinkFirmaSal | null;
  onClose: () => void;
  orderId: string;
  companyId: string;
}

export function InviaLinkFirmaSal({ link, onClose, orderId, companyId }: Props) {
  const tr = useT();
  const queryClient = useQueryClient();
  const contatto = useQuery({
    queryKey: ["sal-contatto-committente", companyId, orderId],
    queryFn: () => leggiContattoSal(companyId, orderId),
    enabled: !!link,
    staleTime: 60_000,
  });

  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [oggetto, setOggetto] = useState("");
  const [testo, setTesto] = useState("");
  const [inviataA, setInviataA] = useState<string | null>(null);

  // Proposta iniziale, una volta per link: dopo, quello che l'utente scrive non si tocca più.
  // Si aggiorna durante il render (non in un effetto): React rifà subito il render con i campi pieni.
  const [propostaPer, setPropostaPer] = useState<string | null>(null);
  if (link && propostaPer !== link.url && !contatto.isLoading) {
    const c = contatto.data ?? { nome: "", email: null, telefono: null, commessa: "", azienda: "" };
    const proposta = testoInvitoFirma(c, link.numeroSal, link.url);
    setEmail(c.email ?? "");
    setTelefono(c.telefono ?? "");
    setOggetto(proposta.oggetto);
    setTesto(proposta.testo);
    setInviataA(null);
    setPropostaPer(link.url);
  }

  const invia = useMutation({
    mutationFn: async () => {
      const destinatario = email.trim();
      const { error } = await supabase.functions.invoke("send-order-message", {
        body: {
          order_id: orderId,
          channel: "email",
          to_name: contatto.data?.nome ?? "",
          to_email: destinatario,
          subject: oggetto.trim(),
          body: testo,
        },
      });
      if (error) throw new Error(await messaggioErroreCompleto(error, tr("Email non inviata.")));
      return destinatario;
    },
    onSuccess: (destinatario) => {
      setInviataA(destinatario);
      toast.success(tr("Email inviata a {email}", { email: destinatario }));
      void queryClient.invalidateQueries({ queryKey: ["order-messages"] });
    },
    onError: (e: unknown) => {
      toast.error(tr("Email non inviata"), { description: e instanceof Error ? e.message : undefined });
    },
    meta: { silent: true },
  });

  const chiudi = () => {
    setPropostaPer(null);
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

  const linkWa = linkWhatsAppConTesto(telefono, testo);
  const emailOk = emailValida(email);
  const testoOk = testo.trim().length > 0 && (!link || testo.includes(link.url));
  const pronto = propostaPer === link?.url;

  return (
    <Dialog open={!!link} onOpenChange={(open) => { if (!open) chiudi(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr("Link per il cliente")}</DialogTitle>
          <DialogDescription>
            {tr("Il link consente di approvare il SAL. Rileggi destinatario e testo: parte solo quello che mandi tu.")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input readOnly aria-label={tr("Link cliente SAL")} value={link?.url ?? ""} className="min-w-0 flex-1" />
          <Button type="button" variant="outline" onClick={() => void copia()}>
            <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {tr("Copia link")}
          </Button>
        </div>

        {!pronto ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {tr("Preparo il messaggio…")}
          </p>
        ) : (
          <div className="space-y-3 border-t pt-3">
            {contatto.isError && (
              <p className="text-xs text-amber-700">{tr("Non riesco a leggere i contatti del committente: scrivili tu.")}</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="sal-invio-email">{tr("Email del committente")}</Label>
                <Input id="sal-invio-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sal-invio-telefono">{tr("Cellulare per WhatsApp")}</Label>
                <Input id="sal-invio-telefono" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="+39 …" />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sal-invio-oggetto">{tr("Oggetto dell'email")}</Label>
              <Input id="sal-invio-oggetto" value={oggetto} onChange={(e) => setOggetto(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sal-invio-testo">{tr("Testo")}</Label>
              <Textarea id="sal-invio-testo" rows={9} value={testo} onChange={(e) => setTesto(e.target.value)} />
              {!testoOk && testo.trim() && (
                <p className="text-xs text-amber-700">{tr("Nel testo manca il link: il committente non saprebbe dove firmare.")}</p>
              )}
            </div>

            {inviataA && (
              <p className="text-xs text-emerald-700" role="status">
                {tr("Email inviata a {email}. La trovi nel diario della commessa.", { email: inviataA })}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              {linkWa && testoOk ? (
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
              <Button
                type="button"
                onClick={() => invia.mutate()}
                disabled={!emailOk || !testoOk || !oggetto.trim() || invia.isPending}
                title={!emailOk ? tr("Scrivi un indirizzo email valido") : undefined}
              >
                {invia.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="mr-1.5 h-4 w-4" aria-hidden="true" />}
                {inviataA ? tr("Invia di nuovo") : tr("Invia email")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

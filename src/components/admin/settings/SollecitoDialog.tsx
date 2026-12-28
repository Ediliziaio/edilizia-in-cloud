/**
 * Il sollecito a un cliente in ritardo: testo già scritto, da rileggere. L'app
 * non spedisce niente: apre WhatsApp o la posta, e il messaggio lo manda chi legge.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { linkWhatsApp } from "@/lib/opportunita/appuntamentoPrecompilato";
import { mesiAperti, type EventoCliente, type IncassoRegistro } from "./contiServizi";
import { salvaEvento, togliEvento } from "./seguitoCliente";
import { eur, giornoAnno, oggiLocale, testoSollecito, type ContrattoRiga, type Servizio } from "./formatoServizi";
import type { ClienteRegistro } from "./SchedaClienteServizi";

interface Recapiti { first_name: string | null; email: string | null; phone: string | null; optout_whatsapp: boolean | null; optout_email: boolean | null }
interface Props<T extends ContrattoRiga> {
  cliente: ClienteRegistro<T> | null;
  onClose: () => void;
  incassi: Map<string, IncassoRegistro[]>;
  meseCorrente: string;
  servizi: Map<string, Servizio>;
  onFatto: () => void;
}

export function SollecitoDialog<T extends ContrattoRiga>({ cliente, onClose, ...resto }: Props<T>) {
  return (
    <Dialog open={!!cliente} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90vh] gap-3 overflow-y-auto sm:max-w-lg"
        onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.closest("[data-sonner-toaster]")) e.preventDefault(); }}>
        {cliente && <Contenuto key={cliente.id} cliente={cliente} {...resto} />}
      </DialogContent>
    </Dialog>
  );
}

function Contenuto<T extends ContrattoRiga>({ cliente, incassi, meseCorrente, servizi, onFatto }: Omit<Props<T>, "onClose" | "cliente"> & { cliente: ClienteRegistro<T> }) {
  const contactId = cliente.righe[0].contact_id;
  const { data: recapiti, isLoading, isError, refetch } = useQuery({
    enabled: !!contactId,
    queryKey: ["admin", "service-client-recapiti", contactId],
    queryFn: async (): Promise<Recapiti | null> => {
      const { data, error } = await supabase.from("marketing_contacts").select("first_name,email,phone,optout_whatsapp,optout_email").eq("id", contactId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [inRitardo] = useState(() => mesiAperti(cliente.righe, incassi, meseCorrente).filter((m) => m.incasso && (cliente.promessa?.mancata || m.periodo.slice(0, 7) < meseCorrente)));
  const totale = inRitardo.reduce((t, m) => t + m.manca, 0);
  const [bozza] = useState(() => testoSollecito(inRitardo
    .map((m) => ({ periodo: m.periodo, importo: m.manca, servizio: servizi.get(m.contratto.product_line_id)?.nome ?? null }))));
  const [testo, setTesto] = useState(bozza);
  const whatsapp = recapiti?.optout_whatsapp ? null : linkWhatsApp(recapiti?.phone?.trim().replace(/^0(?!0)/, "390"), testo);
  const email = recapiti?.email?.trim() && !recapiti.optout_email ? `mailto:${encodeURIComponent(recapiti.email.trim())}?subject=${encodeURIComponent("Promemoria pagamento")}&body=${encodeURIComponent(testo.replace(/\n/g, "\r\n"))}` : null;
  const rifiuti = [recapiti?.optout_whatsapp && "messaggi WhatsApp", recapiti?.optout_email && "email"].filter(Boolean).join(" ed ");
  const vuoto = !testo.trim();
  // Il sollecito di oggi, anche se segnato prima di riaprire: un secondo invio lo corregge, «Non l'ho mandato» lo toglie.
  const [diOggi] = useState(() => cliente.eventi.filter((e) => e.tipo === "sollecito" && e.giorno === oggiLocale()).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1)?.id ?? null);
  const id = useRef<string | null>(diOggi);
  // Resta segnato anche se l'annullamento non riesce.
  const [segnato, setSegnato] = useState(!!diOggi);
  const avviso = `sollecito-${cliente.id}`;
  const segna = useMutation({
    // Uno alla volta: due clic di fila non devono fare due solleciti.
    scope: { id: avviso },
    mutationFn: async (canale: EventoCliente["canale"]) => {
      if (canale) {
        id.current = await salvaEvento({ contact_id: contactId!, tipo: "sollecito", giorno: oggiLocale(), incassi: inRitardo.map((m) => m.incasso!.id), da: inRitardo[0].periodo, fino: inRitardo.at(-1)!.periodo, importo: totale, canale, promessa_data: null, nota: null }, id.current);
      } else if (id.current) {
        await togliEvento(id.current);
        id.current = null;
      }
    },
    onSuccess: (_, canale) => {
      onFatto();
      setSegnato(!!canale);
      // Un avviso solo: il suo «Annulla» si riferisce sempre all'ultimo invio.
      if (!canale) toast.dismiss(avviso);
      if (!canale) toast.success("Sollecito tolto");
      else toast.success("Segnato come sollecitato oggi", { id: avviso, description: "Se poi non lo mandi, annulla.", style: { pointerEvents: "auto" }, duration: 10_000, action: { label: "Annulla", onClick: () => segna.mutate(null) } });
    },
    onError: (e: unknown, canale) => toast.error(canale ? "Il sollecito non è stato segnato" : "Non annullato: risulta ancora sollecitato oggi", { description: messaggioErrore(e) }),
  });
  const copia = () => navigator.clipboard.writeText(testo).then(() => { toast.success("Testo copiato"); segna.mutate("copia"); }, () => toast.error("Non riesco a copiare: seleziona il testo e copialo a mano."));

  return <>
    <DialogHeader className="text-left">
      <DialogTitle className="pr-8">Sollecito a {cliente.nome}</DialogTitle>
      <DialogDescription>{eur(totale)} {cliente.promessa?.mancata ? "da pagare" : "in ritardo"}. Rileggi il testo: si apre già scritto e lo invii tu.{cliente.sollecitato ? ` Ultimo sollecito il ${giornoAnno(cliente.sollecitato)}.` : ""}</DialogDescription>
    </DialogHeader>
    <div className="grid gap-1.5">
      <Label htmlFor="testo-sollecito">Messaggio</Label>
      <TestoCheCresce id="testo-sollecito" value={testo} onChange={(e) => setTesto(e.target.value)} minRighe={11} maxAltezza={480} />
    </div>
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {isLoading ? "Cerco telefono ed email…" : isError ? <>Non riesco a leggere i recapiti. <button type="button" className="underline" onClick={() => void refetch()}>Riprova</button></>
        : rifiuti ? `Questo contatto ha chiesto di non ricevere ${rifiuti}.`
        : whatsapp || email ? [recapiti?.phone, recapiti?.email].filter(Boolean).join(" · ") : "Nella scheda contatto mancano telefono ed email: copia il testo e mandalo come preferisci."}
    </p>
    {segnato && <p className="text-xs text-muted-foreground">Segnato come sollecitato oggi. <button type="button" className="font-medium text-primary underline" disabled={segna.isPending} onClick={() => segna.mutate(null)}>Non l'ho mandato</button></p>}
    <div className="flex flex-wrap gap-2">
      {whatsapp && !vuoto && <Button asChild className="flex-1 gap-1.5"><a href={whatsapp} onClick={() => segna.mutate("whatsapp")} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" /> Apri WhatsApp</a></Button>}
      {email && !vuoto && <Button asChild variant={whatsapp ? "outline" : "default"} className="flex-1 gap-1.5"><a href={email} onClick={() => segna.mutate("email")}><Mail className="h-4 w-4" /> Apri email</a></Button>}
      <Button variant="outline" className="flex-1 gap-1.5" disabled={vuoto} onClick={() => void copia()}><Copy className="h-4 w-4" /> Copia</Button>
    </div>
  </>;
}

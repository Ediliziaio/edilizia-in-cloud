/** I pulsanti per raggiungere una persona, uguali nelle schede cliente e committente. */
import type { ReactNode } from "react";
import { CalendarDays, Mail, MessageSquare, Phone } from "lucide-react";
import { WebCallButton } from "@/components/telephony/WebCallButton";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il link wa.me di un telefono, col prefisso italiano se manca; null senza numero. */
export function linkWhatsApp(telefono: string | null | undefined): string | null {
  const scritto = (telefono ?? "").trim();
  const cifre = scritto.replace(/\D/g, "").replace(/^00/, "");
  if (!cifre) return null;
  // «391 234 5678» è un cellulare italiano, non un numero che ha già il 39: il prefisso si riconosce dalla lunghezza o dal «+».
  return `https://wa.me/${/^(\+|00)/.test(scritto) || cifre.length > 10 ? cifre : `39${cifre}`}`;
}

interface Props {
  telefono: string | null;
  nome: string;
  contactId?: string;
  email: string | null;
  onEmail: () => void;
  onAppuntamento: () => void;
}

/** Il nome di un pulsante a icona, passandoci sopra. */
export function IconaScheda({ etichetta, children }: { etichetta: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><span className="inline-flex">{children}</span></TooltipTrigger>
      <TooltipContent>{etichetta}</TooltipContent>
    </Tooltip>
  );
}

const ICONA = "h-9 w-9";

/** Da computer, in fila nella testata: icone uguali, senza colori che si fanno concorrenza. */
export function AzioniContattoScheda({ telefono, nome, contactId, email, onEmail, onAppuntamento }: Props) {
  const t = useT();
  const waHref = linkWhatsApp(telefono);
  return (
    <>
      {telefono && (
        <IconaScheda etichetta={t("Chiama")}>
          <WebCallButton phone={telefono} name={nome} contactId={contactId} label={t("Chiama")} variant="outline" size="icon" iconOnly className={ICONA} />
        </IconaScheda>
      )}
      {email && (
        <IconaScheda etichetta="Email">
          <Button variant="outline" size="icon" className={ICONA} onClick={onEmail} aria-label="Email"><Mail className="h-4 w-4" /></Button>
        </IconaScheda>
      )}
      {waHref && (
        <IconaScheda etichetta="WhatsApp">
          <Button asChild variant="outline" size="icon" className={ICONA}>
            <a href={waHref} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><MessageSquare className="h-4 w-4" /></a>
          </Button>
        </IconaScheda>
      )}
      <IconaScheda etichetta={t("Appuntamento")}>
        <Button variant="outline" size="icon" className={ICONA} onClick={onAppuntamento} aria-label={t("Appuntamento")}><CalendarDays className="h-4 w-4" /></Button>
      </IconaScheda>
    </>
  );
}

/** Da telefono, sotto il nome: una riga di pulsanti uguali, icona e nome. */
export function AzioniContattoSchedaMobile({ telefono, email, onEmail, onAppuntamento }: Omit<Props, "nome" | "contactId">) {
  const t = useT();
  const waHref = linkWhatsApp(telefono);
  const classe = "h-12 min-w-0 flex-auto flex-col gap-0.5 px-1.5 text-[11px] font-medium";
  return (
    <div className="mt-2 flex gap-1.5 md:hidden">
      {telefono && (
        <Button asChild variant="outline" className={classe}>
          <a href={`tel:${telefono}`}><Phone className="h-4 w-4" /> {t("Chiama")}</a>
        </Button>
      )}
      {waHref && (
        <Button asChild variant="outline" className={classe}>
          <a href={waHref} target="_blank" rel="noopener noreferrer"><MessageSquare className="h-4 w-4" /> WhatsApp</a>
        </Button>
      )}
      {email && (
        <Button variant="outline" className={classe} onClick={onEmail}><Mail className="h-4 w-4" /> Email</Button>
      )}
      <Button variant="outline" className={classe} onClick={onAppuntamento}><CalendarDays className="h-4 w-4" /> {t("Appuntamento")}</Button>
    </div>
  );
}

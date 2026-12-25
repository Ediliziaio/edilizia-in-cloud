/** Chiamare, scrivere e farsi portare dal cliente, sul telefono: gli stessi tasti in tutte le pagine del CRM. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, Mail, MessageSquare, Navigation, Phone, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { linkWhatsApp } from "@/components/clients/AzioniContattoScheda";
import { numeroDaChiamare } from "@/lib/crm/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** In fondo a una riga: si chiama senza aprire la scheda. Senza numero non occupa posto. */
export function TastoChiama({ telefono, nome }: { telefono: string | null | undefined; nome: string }) {
  const t = useT();
  const numero = numeroDaChiamare(telefono);
  if (!numero) return null;
  return <a href={`tel:${numero}`} aria-label={t("Chiama {nome}", { nome })} className="grid size-11 shrink-0 place-items-center rounded-full text-emerald-700 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-emerald-300"><Phone className="size-5" aria-hidden="true" /></a>;
}

export function TastoAzione({ icona: Icona, children, a, href, fuori, onClick, rosso, disabled, className }: { icona: LucideIcon; children: ReactNode; a?: string; href?: string; fuori?: boolean; onClick?: () => void; rosso?: boolean; disabled?: boolean; className?: string }) {
  const classe = cn("h-12 min-w-0 justify-start gap-2.5 whitespace-normal px-3 text-left text-[15px] font-medium leading-tight max-[359px]:gap-2 max-[359px]:px-2.5 max-[359px]:text-[14px]", rosso && "text-rose-700 dark:text-rose-300", className);
  const dentro = <><Icona className="size-4 shrink-0" aria-hidden="true" /><span className="min-w-0">{children}</span></>;
  if (a) return <Button variant="outline" className={classe} asChild><Link to={a}>{dentro}</Link></Button>;
  if (href) return <Button variant="outline" className={classe} asChild><a href={href} {...(fuori ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{dentro}</a></Button>;
  return <Button type="button" variant="outline" className={classe} disabled={disabled} onClick={onClick}>{dentro}</Button>;
}

/** «Chiama», «WhatsApp» e «Naviga»: solo quelli che hanno un numero o una via. Vanno dentro una griglia. */
export function TastiPersona({ telefono, naviga, onWhatsApp, className }: { telefono: string | null | undefined; naviga: string | null; onWhatsApp?: () => void; className?: string }) {
  const t = useT();
  const numero = numeroDaChiamare(telefono), wa = numero && linkWhatsApp(telefono);
  return <>
    {numero && <TastoAzione className={className} icona={Phone} href={`tel:${numero}`}>{t("Chiama")}</TastoAzione>}
    {wa && <TastoAzione className={className} icona={MessageSquare} {...(onWhatsApp ? { onClick: onWhatsApp } : { href: wa, fuori: true })}>WhatsApp</TastoAzione>}
    {naviga && <TastoAzione className={className} icona={Navigation} href={naviga} fuori>{t("Naviga")}</TastoAzione>}
  </>;
}

/** Sotto il nome, nella scheda di un cliente: due per riga, larghi uguali, a portata di pollice. */
export function AzioniPersonaTelefono({ telefono, email, naviga, onWhatsApp, onEmail, onAppuntamento, inRiga, className }: {
  telefono: string | null | undefined;
  email: string | null | undefined;
  naviga: string | null;
  /** Scrive dalla scheda invece di aprire WhatsApp. */
  onWhatsApp?: () => void;
  onEmail: () => void;
  onAppuntamento?: () => void;
  /** Una riga sola, icona sopra: dove sotto c'è una conversazione che ha bisogno di posto. */
  inRiga?: boolean;
  className?: string;
}) {
  const t = useT();
  const tasto = inRiga ? "h-[52px] flex-auto flex-col justify-center gap-0.5 px-1 text-center text-xs max-[359px]:gap-0.5 max-[359px]:px-0.5 max-[359px]:text-[11px]" : undefined;
  return <div className={cn(inRiga ? "flex gap-1.5" : "grid grid-cols-2 gap-2", className)}>
    <TastiPersona telefono={telefono} naviga={naviga} onWhatsApp={onWhatsApp} className={tasto} />
    {onAppuntamento && <TastoAzione className={tasto} icona={CalendarPlus} onClick={onAppuntamento}>{t("Appuntamento")}</TastoAzione>}
    {email && <TastoAzione className={tasto} icona={Mail} onClick={onEmail}>Email</TastoAzione>}
  </div>;
}

import type { LucideIcon } from "lucide-react";
import { CalendarDays, ContactRound, FileSignature, Handshake, LayoutDashboard, ListChecks, Mail, Megaphone, MessageCircle, MessagesSquare, PieChart, Share2, Star, Target, TrendingUp, Workflow } from "lucide-react";
import type { MultiCompanyAccess } from "@/types/auth";

/** Gli strumenti di un cliente che l'agenzia apre dall'area: ogni voce è una pagina del gestionale del cliente, coi permessi che lui ha dato. Nomi e icone sono quelli del suo menu. */
export interface Strumento { nome: string; pagina: string; icona: LucideIcon }
export const STRUMENTI: readonly { gruppo: string; icona: LucideIcon; voci: readonly Strumento[] }[] = [
  { gruppo: "CRM e vendita", icona: Handshake, voci: [
    { nome: "Dashboard marketing", pagina: "/azienda/marketing", icona: LayoutDashboard },
    { nome: "Contatti", pagina: "/azienda/marketing/contatti", icona: ContactRound },
    { nome: "Opportunità", pagina: "/azienda/marketing/opportunita", icona: Target },
    { nome: "Appuntamenti", pagina: "/azienda/marketing/calendario", icona: CalendarDays },
    { nome: "Preventivi", pagina: "/azienda/marketing/preventivi", icona: FileSignature },
    { nome: "Reportistica", pagina: "/azienda/marketing/reportistica", icona: PieChart },
  ] },
  { gruppo: "Marketing", icona: TrendingUp, voci: [
    { nome: "Pubblicità", pagina: "/azienda/marketing/pubblicita", icona: Megaphone },
    { nome: "Moduli lead", pagina: "/azienda/impostazioni/lead-forms", icona: ListChecks },
    { nome: "Social", pagina: "/azienda/marketing/social", icona: Share2 },
    { nome: "Recensioni", pagina: "/azienda/marketing/reputazione", icona: Star },
  ] },
  { gruppo: "Comunicazione", icona: MessagesSquare, voci: [
    { nome: "Email marketing", pagina: "/azienda/marketing/email", icona: Mail },
    { nome: "WhatsApp", pagina: "/azienda/whatsapp", icona: MessageCircle },
    { nome: "Automazioni", pagina: "/azienda/automazioni", icona: Workflow },
  ] },
];

/** Quello che si crea dentro l'azienda del cliente. */
export const CREA: readonly Strumento[] = [
  { nome: "Campagna Meta", pagina: "/azienda/marketing/pubblicita?mode=create&platform=meta", icona: Megaphone },
  { nome: "Campagna Google", pagina: "/azienda/marketing/pubblicita?mode=create&platform=google", icona: Megaphone },
  { nome: "Automazione", pagina: "/azienda/marketing/automazioni/nuova", icona: Workflow },
  { nome: "Preventivo", pagina: "/azienda/marketing/preventivi/nuovo", icona: FileSignature },
];

type Accesso = Pick<MultiCompanyAccess, "company_id" | "access_role" | "company">;
export interface AziendaGestibile { id: string; nome: string; logo: string | null }
/** Le aziende dove si può lavorare: stesse due qualifiche che aprono il quadro marketing dal cambio azienda. */
export function aziendeGestibili(accessi: readonly Accesso[]): AziendaGestibile[] {
  return accessi.filter((a) => a.access_role === "company_admin" || a.access_role === "company_staff")
    .map((a) => ({ id: a.company_id, nome: a.company?.name || "Azienda", logo: a.company?.logo_url ?? null })).sort((x, y) => x.nome.localeCompare(y.nome, "it"));
}
/** Il cliente scelto, se l'indirizzo ne dice uno. */
export const clienteDaIndirizzo = (pathname: string, search: string) => /^\/agenzia\/clienti\/([^/]+)/.exec(pathname)?.[1] ?? new URLSearchParams(search).get("cliente");

/** L'indirizzo di una sezione per il cliente scelto: cliente e periodo restano passando da una pagina all'altra. La panoramica di un cliente è la sua scheda. */
export function indirizzoSezione(sezione: string, cliente: string, periodo = ""): string {
  const scheda = sezione === "/agenzia" && cliente;
  const p = new URLSearchParams();
  if (cliente && !scheda) p.set("cliente", cliente);
  if (periodo) p.set("periodo", periodo);
  return `${scheda ? `/agenzia/clienti/${cliente}` : sezione}${p.size ? `?${p}` : ""}`;
}
/** Dove si va cambiando cliente in alto: la stessa sezione, coi filtri che valgono ancora. */
export function cambiaCliente(pathname: string, search: string, cliente: string): string {
  const p = new URLSearchParams(search);
  if (pathname === "/agenzia" || pathname.startsWith("/agenzia/clienti/")) return indirizzoSezione("/agenzia", cliente, p.get("periodo") ?? "");
  for (const k of ["cliente", "pagina", "nuova", "per", "titolo"]) p.delete(k);
  if (cliente) p.set("cliente", cliente);
  // Un report dello storico è di un cliente solo: cambiandolo si torna all'elenco.
  return `${pathname.startsWith("/agenzia/report/") ? "/agenzia/report" : pathname}${p.size ? `?${p}` : ""}`;
}

/** Il menu dello studio: voci fisse in alto e aree sotto, come nel gestionale. Modulo puro. */
import { Bell, Briefcase, Building2, CalendarClock, ChartNoAxesColumn, ClipboardCheck, FileText, FolderDown, LayoutDashboard, ListChecks, NotebookTabs, Settings, Users, type LucideIcon } from "lucide-react";

export interface VoceStudio { to: string; label: string; icon: LucideIcon; conta?: "inbox" | "richieste" }
export interface AreaStudio { id: string; label: string; icon: LucideIcon; voci: VoceStudio[] }

export const VOCI_IN_ALTO: VoceStudio[] = [
  { to: "/commercialista", label: "Cruscotto", icon: LayoutDashboard },
  { to: "/commercialista/inbox", label: "Inbox", icon: Bell, conta: "inbox" },
  { to: "/commercialista/richieste", label: "Richieste di modifica", icon: ListChecks, conta: "richieste" },
];
export const AREE_STUDIO: AreaStudio[] = [
  { id: "clienti", label: "Clienti", icon: Building2, voci: [
    { to: "/commercialista/clienti", label: "Elenco clienti", icon: NotebookTabs },
    { to: "/commercialista/quadro", label: "Numeri e IVA", icon: ChartNoAxesColumn },
    { to: "/commercialista/report", label: "Report al titolare", icon: FileText },
  ] },
  { id: "adempimenti", label: "Adempimenti", icon: ClipboardCheck, voci: [
    { to: "/commercialista/scadenzario", label: "Scadenzario", icon: CalendarClock },
    { to: "/commercialista/chiusure", label: "Revisione", icon: ClipboardCheck },
    { to: "/commercialista/esportazioni", label: "Scarica documenti", icon: FolderDown },
  ] },
  { id: "studio", label: "Studio", icon: Briefcase, voci: [
    { to: "/commercialista/team", label: "Team", icon: Users },
    { to: "/commercialista/profilo", label: "Profilo", icon: Settings },
  ] },
];

const TUTTE = [...VOCI_IN_ALTO.map((voce) => ({ voce, area: null as AreaStudio | null })), ...AREE_STUDIO.flatMap((area) => area.voci.map((voce) => ({ voce, area })))];
/** La voce accesa: quella esatta o quella che contiene la pagina (la scheda sta sotto l'elenco clienti). */
export function doveSonoStudio(pathname: string) {
  const qui = pathname.replace(/\/+$/, "");
  return TUTTE.find(({ voce }) => qui === voce.to || (voce.to !== "/commercialista" && qui.startsWith(`${voce.to}/`))) ?? null;
}

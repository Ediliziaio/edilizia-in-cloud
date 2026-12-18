import { BriefcaseBusiness, Contact, Route, Scale, FileText, FolderCog, LayoutDashboard, ListChecks, Megaphone, Plug, Target, UsersRound, type LucideIcon } from "lucide-react";

/** Le pagine dell’area agenzia, nell’ordine della barra. */
export interface Sezione { a: string; nome: string; icona: LucideIcon }
export const PRIME: readonly Sezione[] = [{ a: "/agenzia", nome: "Panoramica", icona: LayoutDashboard }, { a: "/agenzia/attivita", nome: "Attività", icona: ListChecks }];
export const GRUPPI: readonly { nome: string; icona: LucideIcon; voci: readonly Sezione[] }[] = [
  { nome: "Risultati", icona: Megaphone, voci: [{ a: "/agenzia/lead", nome: "Lead", icona: UsersRound }, { a: "/agenzia/campagne", nome: "Campagne", icona: Megaphone }, { a: "/agenzia/commerciale", nome: "Commerciale", icona: BriefcaseBusiness }, { a: "/agenzia/percorso", nome: "Dal lead all'ordine", icona: Route }] },
  { nome: "Gestione", icona: FolderCog, voci: [{ a: "/agenzia/obiettivi", nome: "Obiettivi e budget", icona: Target }, { a: "/agenzia/team", nome: "Team", icona: Contact }, { a: "/agenzia/report", nome: "Report", icona: FileText }, { a: "/agenzia/collegamenti", nome: "Collegamenti", icona: Plug }, { a: "/agenzia/regole", nome: "Regole e soglie", icona: Scale }] },
];
export const sezioneAttiva = (pathname: string, a: string) => (a === "/agenzia" ? pathname === "/agenzia" || pathname.startsWith("/agenzia/clienti/") : pathname === a || pathname.startsWith(`${a}/`));

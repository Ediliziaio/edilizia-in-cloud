/**
 * Menu App mobile per SuperAdmin — griglia categorizzata di tutte le sezioni.
 * Ispirato al design di CampoMenu: sezioni raggruppate, ricerca, profilo utente.
 * Sostituisce la sidebar su mobile.
 */
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  LayoutDashboard, Building, MessageSquare, Gift, Blocks,
  LifeBuoy, Megaphone, Mail, ClipboardCheck,
  Users, Target, CalendarDays, MessageCircle,
  LineChart, Settings, AlertTriangle,
  Search, LogOut,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

interface AppItem {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  url: string;
  permission: string;
}

interface AppSection {
  title: string;
  tono: { riquadro: string; titolo: string };
  items: AppItem[];
}

// Un colore per area, come nell'app dell'azienda.
const BLU = { riquadro: "border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300", titolo: "text-blue-700 dark:text-blue-300" };
const ARANCIO = { riquadro: "border-orange-100 bg-orange-50 text-orange-600 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-300", titolo: "text-orange-700 dark:text-orange-300" };
const VERDE = { riquadro: "border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300", titolo: "text-emerald-700 dark:text-emerald-300" };
const VIOLA = { riquadro: "border-violet-100 bg-violet-50 text-violet-600 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300", titolo: "text-violet-700 dark:text-violet-300" };
const ROSA = { riquadro: "border-rose-100 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300", titolo: "text-rose-700 dark:text-rose-300" };
const AZZURRO = { riquadro: "border-cyan-100 bg-cyan-50 text-cyan-600 dark:border-cyan-900 dark:bg-cyan-950/50 dark:text-cyan-300", titolo: "text-cyan-700 dark:text-cyan-300" };
const GRIGIO = { riquadro: "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300", titolo: "text-slate-600 dark:text-slate-300" };

// Le stesse pagine del menu da computer, con gli indirizzi veri (prima quasi
// tutte puntavano a rimandi) e senza gli strumenti da scrivania: niente import
// CSV né Operazioni da telefono (stanno nelle Impostazioni).
const allSections: AppSection[] = [
  {
    title: "Panoramica",
    tono: BLU,
    items: [
      { icon: LayoutDashboard, label: "Dashboard", url: "/admin", permission: "can_view_platform_stats" },
    ],
  },
  {
    title: "Clienti",
    tono: ARANCIO,
    items: [
      { icon: Building, label: "Aziende", url: "/admin/aziende", permission: "super_admin" },
      { icon: Users, label: "Utenti", url: "/admin/utenti", permission: "super_admin" },
      { icon: LifeBuoy, label: "Assistenza", url: "/admin/cs", permission: "can_manage_companies" },
      { icon: ClipboardCheck, label: "Attività", url: "/admin/attivita", permission: "can_manage_companies" },
    ],
  },
  {
    title: "Fatturato",
    tono: VERDE,
    items: [
      { icon: LineChart, label: "Fatturato", url: "/admin/fatturato", permission: "billing_read" },
      { icon: AlertTriangle, label: "Insoluti", url: "/admin/insoluti", permission: "billing_read" },
    ],
  },
  {
    title: "Prodotto",
    tono: VIOLA,
    items: [
      { icon: Blocks, label: "Funzionalità", url: "/admin/feature-flags", permission: "super_admin" },
      { icon: Megaphone, label: "Annunci", url: "/admin/annunci", permission: "can_view_platform_stats" },
    ],
  },
  {
    title: "Marketing e vendita",
    tono: ROSA,
    items: [
      { icon: LayoutDashboard, label: "Dashboard CRM", url: "/admin/marketing/dashboard", permission: "can_manage_marketing" },
      { icon: Users, label: "Contatti", url: "/admin/marketing/contatti", permission: "crm_operatore" },
      { icon: Target, label: "Opportunità", url: "/admin/marketing/opportunita", permission: "crm_operatore" },
      { icon: CalendarDays, label: "Calendario", url: "/admin/marketing/calendario", permission: "crm_operatore" },
      { icon: Mail, label: "Email", url: "/admin/marketing/email", permission: "can_manage_marketing" },
      { icon: MessageCircle, label: "WhatsApp", url: "/admin/marketing/whatsapp", permission: "can_manage_marketing" },
      { icon: MessageSquare, label: "WhatsApp telefono", url: "/admin/marketing/whatsapp-locale", permission: "can_manage_marketing" },
    ],
  },
  {
    title: "Growth",
    tono: AZZURRO,
    items: [
      { icon: Gift, label: "Referral", url: "/admin/referral", permission: "super_admin" },
    ],
  },
  {
    title: "Account",
    tono: GRIGIO,
    items: [
      { icon: Settings, label: "Impostazioni", url: "/admin/impostazioni", permission: "can_view_platform_stats" },
    ],
  },
];

export default function AdminMobileMenu() {
  const isMobile = useIsMobile();
  const { profile, signOut } = useAuth();
  const { permissions } = useSuperAdminPermissions();
  const [search, setSearch] = useState("");

  // Desktop: redirect to dashboard — this page is mobile-only
  if (!isMobile) return <Navigate to="/admin" replace />;

  const initials = (profile?.first_name?.[0] ?? "") + (profile?.last_name?.[0] ?? "");

  // Filter by permissions
  const permittedSections = allSections
    .map((s) => ({
      ...s,
      items: s.items.filter((item) => {
        const perm = item.permission as keyof typeof permissions;
        return permissions[perm] === true;
      }),
    }))
    .filter((s) => s.items.length > 0);

  // Filter by search
  const filteredSections = search.trim()
    ? permittedSections
        .map((s) => ({
          ...s,
          items: s.items.filter((i) =>
            i.label.toLowerCase().includes(search.toLowerCase())
          ),
        }))
        .filter((s) => s.items.length > 0)
    : permittedSections;

  return (
    <div className="space-y-2 pb-2">
      <div className="flex items-center gap-2">
        <h1 className="min-w-0 flex-1 text-lg font-bold text-foreground">App</h1>
        <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Avatar className="size-8 shrink-0">
            <AvatarFallback className="bg-primary/10 text-[11px] font-semibold text-primary">{initials}</AvatarFallback>
          </Avatar>
          <span className="truncate">{profile?.first_name} {profile?.last_name}</span>
        </span>
        <button type="button" onClick={() => signOut()} aria-label="Esci" className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-background text-foreground">
          <LogOut className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          placeholder="Cerca app"
          aria-label="Cerca app"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 w-full rounded-xl border border-border/60 bg-background pl-10 pr-4 text-base placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </div>

      {/* Come «App» dell'area azienda: sezioni senza riquadro, cinque icone per riga. */}
      {filteredSections.map((section) => (
        <section key={section.title} aria-label={section.title} className="border-t border-border/50 pt-2">
          <p className={cn("mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide", section.tono.titolo)}>{section.title}</p>
          <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">
            {section.items.map((item) => (
              <Link key={item.url} to={item.url} className="flex min-w-0 flex-col items-center gap-1 rounded-xl py-1 transition-transform active:scale-95">
                <span className={cn("flex size-[52px] items-center justify-center rounded-2xl border", section.tono.riquadro)}>
                  <item.icon className="size-6" />
                </span>
                <span className="line-clamp-2 w-full hyphens-auto break-words text-center text-[11px] font-medium leading-tight text-foreground">{item.label}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {filteredSections.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">Nessuna app trovata per &quot;{search}&quot;</p>
      )}
    </div>
  );
}

/**
 * Menu App mobile per SuperAdmin — griglia categorizzata di tutte le sezioni.
 * Ispirato al design di CampoMenu: sezioni raggruppate, ricerca, profilo utente.
 * Sostituisce la sidebar su mobile.
 */
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { ChevronRight, LogOut, Search, Settings, type LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cercaNelMenu, GRUPPI_ADMIN, GRUPPI_MARKETING, permessa, VOCI_ADMIN, VOCI_MARKETING, VOCI_QUOTIDIANE, type VoceAdmin } from "@/config/adminNav";
import { getBadgeForNavItem, useAdminSidebarBadges } from "@/hooks/useAdminSidebarBadges";

// Un colore per area, come nell'app dell'azienda.
const BLU = { riquadro: "border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300", titolo: "text-blue-700 dark:text-blue-300" };
const ARANCIO = { riquadro: "border-orange-100 bg-orange-50 text-orange-600 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-300", titolo: "text-orange-700 dark:text-orange-300" };
const VERDE = { riquadro: "border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300", titolo: "text-emerald-700 dark:text-emerald-300" };
const VIOLA = { riquadro: "border-violet-100 bg-violet-50 text-violet-600 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300", titolo: "text-violet-700 dark:text-violet-300" };
const ROSA = { riquadro: "border-rose-100 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300", titolo: "text-rose-700 dark:text-rose-300" };
const AZZURRO = { riquadro: "border-cyan-100 bg-cyan-50 text-cyan-600 dark:border-cyan-900 dark:bg-cyan-950/50 dark:text-cyan-300", titolo: "text-cyan-700 dark:text-cyan-300" };
const GRIGIO = { riquadro: "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300", titolo: "text-slate-600 dark:text-slate-300" };

interface AppSection {
  id: string;
  title: string;
  tono: { riquadro: string; titolo: string };
  items: VoceAdmin[];
}

const TONI: Record<string, AppSection["tono"]> = {
  sa_clienti: ARANCIO, sa_revenue: VERDE, sa_sistema: AZZURRO, sa_ai: VIOLA, sa_prodotto: BLU, sa_listini: GRIGIO, sa_growth: ROSA,
};

// Le stesse voci del menu da computer, dalla stessa lista: una pagina nuova compare in tutti e due i posti.
const SEZIONI: AppSection[] = [
  { id: "ogni-giorno", title: "Ogni giorno", tono: BLU, items: VOCI_QUOTIDIANE },
  ...GRUPPI_ADMIN.map((g) => ({ id: g.id, title: g.label, tono: TONI[g.id] ?? GRIGIO, items: VOCI_ADMIN.filter((v) => v.subcategory === g.id) })),
  ...GRUPPI_MARKETING.map((g) => ({ id: g.id, title: `Marketing · ${g.label}`, tono: ROSA, items: VOCI_MARKETING.filter((v) => v.subcategory === g.id) })),
];

function Icona({ to, icona: Icona, nome, tono, conta }: { to: string; icona: LucideIcon; nome: string; tono: AppSection["tono"]; conta?: { count?: number; dot?: boolean; variant: string } | null }) {
  return (
    <Link to={to} className="flex min-w-0 flex-col items-center gap-1 rounded-xl py-1 transition-transform active:scale-95">
      <span className={cn("relative flex size-[52px] items-center justify-center rounded-2xl border", tono.riquadro)}>
        <Icona className="size-6" aria-hidden="true" />
        {!!conta?.count && (
          <span className={cn("absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums",
            conta.variant === "destructive" ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground")}>{conta.count > 99 ? "99+" : conta.count}</span>
        )}
      </span>
      <span className="line-clamp-2 w-full hyphens-auto break-words text-center text-[11px] font-medium leading-tight text-foreground">{nome}</span>
    </Link>
  );
}

export default function AdminMobileMenu() {
  const isMobile = useIsMobile();
  const { profile, signOut } = useAuth();
  const { permissions } = useSuperAdminPermissions();
  const { data: badges } = useAdminSidebarBadges();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");

  // Desktop: redirect to dashboard — this page is mobile-only
  if (!isMobile) return <Navigate to="/admin" replace />;

  const initials = (profile?.first_name?.[0] ?? "") + (profile?.last_name?.[0] ?? "");

  const sezioni = SEZIONI.map((s) => ({ ...s, items: s.items.filter((v) => permessa(v, permissions)) })).filter((s) => s.items.length > 0);
  const cercando = !!search.trim();
  const trovate = cercando ? cercaNelMenu(search, permissions) : [];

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
          type="search"
          enterKeyHint="go"
          placeholder="Cerca una pagina…"
          aria-label="Cerca una pagina"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && trovate[0]) navigate(trovate[0].url); }}
          className="h-10 w-full rounded-xl border border-border/60 bg-background pl-10 pr-4 text-base placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </div>

      {cercando ? (
        <>
          <p role="status" className="px-1 text-xs text-muted-foreground">
            {trovate.length === 0 ? <>Nessuna pagina trovata per «{search.trim()}»</> : trovate.length === 1 ? "1 pagina trovata" : `${trovate.length} pagine trovate`}
          </p>
          {trovate.length > 0 && (
            <ul className="divide-y rounded-xl border bg-card">
              {trovate.map((v) => (
                <li key={v.url}>
                  <Link to={v.url} className="flex min-h-12 items-center gap-3 px-3 py-2">
                    <v.icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{v.title}</span>
                    {v.dove && <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">{v.dove}</span>}
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          {/* Come «App» dell'area azienda: sezioni senza riquadro, cinque icone per riga. */}
          {sezioni.map((section) => (
            <section key={section.id} aria-label={section.title} className="border-t border-border/50 pt-2">
              <p className={cn("mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide", section.tono.titolo)}>{section.title}</p>
              <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">
                {section.items.map((v) => <Icona key={v.url} to={v.url} icona={v.icon} nome={v.title} tono={section.tono} conta={getBadgeForNavItem(v.url, badges)} />)}
              </div>
            </section>
          ))}
          {permissions.can_view_platform_stats && (
            <section aria-label="Account" className="border-t border-border/50 pt-2">
              <p className={cn("mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide", GRIGIO.titolo)}>Account</p>
              <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">
                <Icona to="/admin/impostazioni" icona={Settings} nome="Impostazioni" tono={GRIGIO} />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

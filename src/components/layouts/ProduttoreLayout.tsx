import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Factory, Users, Palette, Wallet, LogOut, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NAV = [
  { to: "/produttore", end: true, label: "Rivenditori", Icon: Users },
  { to: "/produttore/branding", end: false, label: "Brand & dominio", Icon: Palette },
  { to: "/produttore/fatturazione", end: false, label: "Fatturazione", Icon: Wallet },
  { to: "/produttore/impostazioni", end: false, label: "Impostazioni", Icon: Settings },
];

/**
 * Layout dedicato dell'area Produttore (produttore.ediliziaincloud.com).
 * Responsive: sidebar su desktop (lg+), griglia di navigazione su mobile.
 */
export function ProduttoreLayout() {
  const t = useT();
  const { signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate("/produttore-login", { replace: true });
  };

  return (
    <div className="flex h-dvh flex-col bg-muted/30 lg:flex-row">
      {/* Sidebar — desktop */}
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-card lg:flex">
        <div className="border-b p-4">
          <img src={ediliziaLogo} alt="Edilizia in Cloud" className="h-8 object-contain" />
          <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Factory className="h-3.5 w-3.5" /> {t("Area Produttore")}
          </p>
        </div>
        <nav className="flex-1 space-y-1 p-2">
          {NAV.map(({ to, end, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                )
              }
            >
              <Icon className="h-4 w-4" />
              {t(label)}
            </NavLink>
          ))}
        </nav>
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 text-muted-foreground"
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" /> {t("Esci")}
          </Button>
        </div>
      </aside>

      {/* Top-bar — mobile */}
      <header className="flex items-center gap-1 border-b bg-card p-2 lg:hidden">

        <nav className="grid min-w-0 flex-1 grid-cols-2 gap-1 sm:grid-cols-4">
          {NAV.map(({ to, end, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex min-h-11 items-center gap-1 rounded-lg px-1.5 py-2 text-xs font-medium transition-colors",
                  isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                )
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {t(label)}
            </NavLink>
          ))}
        </nav>
        <Button
          variant="ghost"
          size="icon"
          className="h-10 w-10 shrink-0 text-muted-foreground"
          onClick={handleLogout}
          aria-label={t("Esci")}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </header>

      <main className="min-w-0 flex-1 overflow-auto motion-reduce:[&_*]:!transition-none">
        <Outlet />
      </main>
    </div>
  );
}

export default ProduttoreLayout;

/** Area di chi segue il marketing di più aziende. Usa gli accessi multi-azienda che ogni azienda concede da sé. */
import { Link, Outlet, useNavigate } from "react-router-dom";
import { ArrowLeft, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuickLoginReturnBanner } from "@/components/admin/QuickLoginReturnBanner";
import { useAuth } from "@/contexts/AuthContext";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

export default function AgenziaLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-background print:bg-white">
      <div className="sticky top-0 z-20 print:hidden">
        <header className="border-b bg-[#07111f] text-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <Link to="/agenzia" className="flex min-w-0 items-center gap-3">
              <img src={ediliziaLogo} alt="Edilizia in Cloud" className="h-6 w-auto shrink-0 brightness-0 invert" />
              <span className="truncate text-sm font-semibold">Area agenzia</span>
            </Link>
            <div className="flex shrink-0 items-center gap-1">
              <span className="hidden max-w-56 truncate px-2 text-xs text-white/60 md:block">{user?.email}</span>
              <Button asChild size="sm" variant="ghost" className="gap-1.5 text-white/80 hover:bg-white/10 hover:text-white">
                <Link to="/azienda" aria-label="Torna al gestionale"><ArrowLeft aria-hidden="true" className="size-4" /><span className="hidden sm:inline">Gestionale</span></Link>
              </Button>
              <Button size="sm" variant="ghost" aria-label="Esci" className="text-white/80 hover:bg-white/10 hover:text-white"
                onClick={async () => { await signOut(); navigate("/login"); }}><LogOut aria-hidden="true" className="size-4" /></Button>
            </div>
          </div>
        </header>
        <QuickLoginReturnBanner />
      </div>
      <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7 print:p-0"><Outlet /></main>
    </div>
  );
}

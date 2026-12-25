/**
 * AdminPortalePage — Portale Formazione Superadmin
 *
 * Riusa PortalePage.tsx (5500+ righe di UI condivisa) con prop
 * `portalContext="admin"` per:
 *   - niente seed cantiere
 *   - niente sync localStorage (single source of truth: DB Supabase)
 *
 * Scoping: PlatformCompanyProvider sostituisce effectiveCompany con la
 * PLATFORM_ADMIN_COMPANY_ID → RLS filtra automaticamente.
 *
 * Use cases:
 *   1. Corsi interni team Superadmin (onboarding platform_manager,
 *      procedure vendita/CS, manuali tecnici interni).
 *   2. Corsi "template" da concedere alle aziende clienti via grant
 *      (corso marketing, corso vendita serramenti, sicurezza, ecc.).
 *
 * AdminPortaleDistributionBar («Gestisci accessi» in testata) compare SOLO
 * quando esistono corsi da aprire.
 */
import { lazy, Suspense } from "react";
import { GraduationCap } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPortaleDistributionBar } from "@/components/admin/portale/AdminPortaleDistributionBar";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";

// PortalePage è pesante (~5500 righe) — lazy obbligatorio.
const PortalePage = lazy(() => import("@/pages/azienda/personale/PortalePage"));

export default function AdminPortalePage() {
  return (
    <PlatformCompanyProvider>
      <AdminPortaleInner />
    </PlatformCompanyProvider>
  );
}

function AdminPortaleInner() {
  // ── Conta i corsi platform per decidere se mostrare la DistributionBar.
  //
  // staleTime ridotto a 5s + refetchOnWindowFocus → quando l'utente crea il
  // primo corso e poi torna sul tab, la barra appare quasi subito invece di
  // aspettare 30s.
  const { data: hasCourses } = useQuery({
    queryKey: ["admin-portale-has-courses"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("portal_courses")
        .select("id", { count: "exact", head: true })
        .eq("company_id", PLATFORM_ADMIN_COMPANY_ID);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
    staleTime: 5_000,
    refetchOnWindowFocus: true,
    refetchInterval: 15_000, // bonus: refresh ogni 15s in background
  });

  return (
    <PaginaAzienda titolo="Portale Formazione" icona={GraduationCap}>
      {hasCourses && <AdminPortaleDistributionBar />}

      <Suspense fallback={<PortaleSkeleton />}>
        <PortalePage portalContext="admin" />
      </Suspense>
    </PaginaAzienda>
  );
}

function PortaleSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

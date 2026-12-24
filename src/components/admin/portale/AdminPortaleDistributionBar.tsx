/**
 * «Gestisci accessi» del Portale Formazione: a quali aziende si apre un corso della piattaforma.
 * Il corso resta uno solo (azienda piattaforma) e le aziende lo leggono: niente copie, le modifiche le vedono subito.
 */
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Send, ShieldCheck, Users2, XCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { logAdminAuditAction } from "@/lib/admin/auditLog";
import {
  listPortalCourseGrants,
  grantPortalCourseToCompanies,
  revokePortalCourseFromCompanies,
  type PortalCourseGrant,
} from "@/lib/portalLearningApi";

interface AdminPortalCourseLite {
  id: string;
  title: string;
  area: string;
  status: string;
}

interface CompanyLite {
  id: string;
  name: string;
  logo_url: string | null;
}

export function AdminPortaleDistributionBar() {
  const [open, setOpen] = useState(false);

  // Compare quando si sa che ci sono corsi, cioè dopo gli altri comandi: `order-first` lo tiene al suo posto.
  return (
    <>
      <ComandiPagina
        azioni={
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "order-first")} aria-label="Gestisci accessi" title="Apri un corso alle aziende clienti" onClick={() => setOpen(true)}>
            <ShieldCheck aria-hidden="true" />
            <span className="max-sm:sr-only">Gestisci accessi</span>
          </Button>
        }
      />
      <AdminPortaleGrantsDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

interface AdminPortaleGrantsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function AdminPortaleGrantsDialog({ open, onOpenChange }: AdminPortaleGrantsDialogProps) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<"grant" | "current">("grant");
  const [search, setSearch] = useState("");
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<Set<string>>(new Set());

  // ── Lista corsi Superadmin ──────────────────────────────────────────
  const coursesQuery = useQuery({
    queryKey: ["admin-portale-courses"],
    enabled: open,
    queryFn: async (): Promise<AdminPortalCourseLite[]> => {
      const { data, error } = await supabase
        .from("portal_courses")
        .select("id,title,area,status")
        .eq("company_id", PLATFORM_ADMIN_COMPANY_ID)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AdminPortalCourseLite[];
    },
    staleTime: 60_000,
  });

  // ── Aziende clienti ─────────────────────────────────────────────────
  const companiesQuery = useQuery({
    queryKey: ["admin-portale-target-companies"],
    enabled: open,
    queryFn: async (): Promise<CompanyLite[]> => {
      const { data, error } = await supabase
        .from("companies")
        .select("id,name,logo_url")
        .eq("is_platform_admin_company", false)
        .order("name");
      if (error) throw error;
      return (data ?? []) as CompanyLite[];
    },
    staleTime: 5 * 60_000,
  });

  // ── Grants del corso selezionato (per tab "Già concessi") ──────────
  const grantsQuery = useQuery({
    queryKey: ["admin-portale-grants", selectedCourseId],
    enabled: open && !!selectedCourseId,
    queryFn: () => listPortalCourseGrants(selectedCourseId!),
    staleTime: 30_000,
  });

  const filteredCompanies = useMemo(() => {
    const term = search.trim().toLowerCase();
    const all = companiesQuery.data ?? [];
    if (!term) return all;
    return all.filter((c) => c.name.toLowerCase().includes(term));
  }, [companiesQuery.data, search]);

  // Aziende già concesse → escludile dalla selezione "Concedi" (no double-grant)
  const alreadyGrantedIds = useMemo(() => {
    const set = new Set<string>();
    (grantsQuery.data ?? [])
      .filter((g) => g.status === "granted")
      .forEach((g) => set.add(g.targetCompanyId));
    return set;
  }, [grantsQuery.data]);

  const grantedCompanies = useMemo(
    () => (grantsQuery.data ?? []).filter((g) => g.status === "granted"),
    [grantsQuery.data],
  );

  // ── Mutations ──────────────────────────────────────────────────────
  const grantMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCourseId) throw new Error("Seleziona un corso");
      if (selectedCompanyIds.size === 0) throw new Error("Seleziona almeno un'azienda");
      return grantPortalCourseToCompanies(selectedCourseId, Array.from(selectedCompanyIds));
    },
    onSuccess: (result) => {
      void logAdminAuditAction({
        action: "portal_course.grant.bulk",
        targetType: "portal_course",
        targetId: selectedCourseId ?? undefined,
        details: {
          granted_count: result.grantedCount,
          skipped_count: result.skippedCount,
          target_company_ids: Array.from(selectedCompanyIds),
        },
      });
      toast.success(
        result.grantedCount > 0
          ? `Accesso concesso a ${result.grantedCount} aziende`
          : "Nessun nuovo accesso (tutte già autorizzate)",
        result.skippedCount > 0
          ? { description: `${result.skippedCount} skippate (auto-grant o errori)` }
          : undefined,
      );
      setSelectedCompanyIds(new Set());
      qc.invalidateQueries({ queryKey: ["admin-portale-grants", selectedCourseId] });
    },
    onError: (error) => {
      const message = (error as Error).message ?? String(error);
      if (
        message.toLowerCase().includes("function") &&
        message.toLowerCase().includes("grant_admin_portal_course")
      ) {
        toast.error("RPC non disponibile", {
          description:
            "Applica la migration 20270527000000_portal_admin_grants.sql per abilitare i grants.",
        });
        return;
      }
      toast.error("Concessione fallita", { description: message });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (targetCompanyId: string) => {
      if (!selectedCourseId) throw new Error("Seleziona un corso");
      return revokePortalCourseFromCompanies(selectedCourseId, [targetCompanyId]);
    },
    onSuccess: (result, targetCompanyId) => {
      void logAdminAuditAction({
        action: "portal_course.grant.revoke",
        targetType: "portal_course",
        targetId: selectedCourseId ?? undefined,
        details: {
          revoked_count: result.revokedCount,
          target_company_id: targetCompanyId,
        },
      });
      toast.success(
        result.revokedCount > 0
          ? "Accesso revocato"
          : "Nessuna revoca (forse già revocato)",
      );
      qc.invalidateQueries({ queryKey: ["admin-portale-grants", selectedCourseId] });
    },
    onError: (error) => {
      toast.error("Revoca fallita", { description: (error as Error).message });
    },
  });

  const toggleCompany = (id: string) => {
    if (alreadyGrantedIds.has(id)) return; // no-op se già grant attivo
    setSelectedCompanyIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectableCompanies = filteredCompanies.filter((c) => !alreadyGrantedIds.has(c.id));
  const toggleAllSelectable = () => {
    if (selectedCompanyIds.size === selectableCompanies.length) {
      setSelectedCompanyIds(new Set());
    } else {
      setSelectedCompanyIds(new Set(selectableCompanies.map((c) => c.id)));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Accessi ai corsi della piattaforma</DialogTitle>
          <DialogDescription>
            Il corso resta uno solo: le aziende lo leggono nel loro portale con la scritta «Piattaforma» e vedono subito ogni modifica.
          </DialogDescription>
        </DialogHeader>

        {coursesQuery.isLoading ? (
          <Skeleton className="h-9 w-full" />
        ) : (coursesQuery.data ?? []).length === 0 ? (
          <StatoVuoto icona={ShieldCheck} titolo="Nessun corso ancora creato" testo="Crea un corso prima di gestirne gli accessi." />
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="corso-da-aprire">Corso</Label>
            <Select
              value={selectedCourseId ?? ""}
              onValueChange={(id) => {
                // Al cambio di corso si azzera la scelta delle aziende: senza, «Concedi accesso»
                // apriva il corso B alle aziende scelte per il corso A.
                if (id !== selectedCourseId) setSelectedCompanyIds(new Set());
                setSelectedCourseId(id);
              }}
            >
              <SelectTrigger id="corso-da-aprire"><SelectValue placeholder="Scegli il corso" /></SelectTrigger>
              <SelectContent>
                {(coursesQuery.data ?? []).map((course) => (
                  <SelectItem key={course.id} value={course.id}>
                    {course.title} <span className="text-muted-foreground">· {course.area} · {course.status}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {selectedCourseId && (
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "grant" | "current")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="grant">Concedi accesso</TabsTrigger>
              <TabsTrigger value="current">Già autorizzate{grantedCompanies.length > 0 && ` (${grantedCompanies.length})`}</TabsTrigger>
            </TabsList>

            <TabsContent value="grant" className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <CampoRicerca etichetta="Cerca azienda" placeholder="Cerca azienda…" valore={search} onCambia={setSearch} />
                <span className="text-xs text-muted-foreground">
                  {selectedCompanyIds.size === 1 ? "1 selezionata" : `${selectedCompanyIds.size} selezionate`}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={toggleAllSelectable} disabled={selectableCompanies.length === 0} className="ml-auto h-8 text-xs">
                  {selectedCompanyIds.size === selectableCompanies.length && selectableCompanies.length > 0 ? "Deseleziona tutte" : "Seleziona tutte"}
                </Button>
              </div>
              <div className="max-h-64 divide-y overflow-y-auto rounded-md border">
                {companiesQuery.isLoading ? (
                  <Skeleton className="m-2 h-16" />
                ) : filteredCompanies.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nessuna azienda {search.trim() ? "trovata" : "disponibile"}</p>
                ) : (
                  filteredCompanies.map((company) => {
                    const isAlreadyGranted = alreadyGrantedIds.has(company.id);
                    return (
                      <label key={company.id} className={`flex items-center gap-2.5 px-3 py-1.5 text-sm ${isAlreadyGranted ? "text-muted-foreground" : "cursor-pointer hover:bg-muted/50"}`}>
                        <Checkbox checked={selectedCompanyIds.has(company.id) || isAlreadyGranted} disabled={isAlreadyGranted} onCheckedChange={() => toggleCompany(company.id)} />
                        <LogoAzienda nome={company.name} logo={company.logo_url} />
                        <span className="min-w-0 flex-1 truncate">{company.name}</span>
                        {isAlreadyGranted && <span className="flex shrink-0 items-center gap-1 text-xs"><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" />Già autorizzata</span>}
                      </label>
                    );
                  })
                )}
              </div>
            </TabsContent>

            <TabsContent value="current">
              {grantsQuery.isLoading ? (
                <Skeleton className="h-16 w-full" />
              ) : grantedCompanies.length === 0 ? (
                <StatoVuoto icona={Users2} titolo="Nessuna azienda ha ancora accesso a questo corso" testo="Da «Concedi accesso» autorizzi le prime." />
              ) : (
                <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
                  {grantedCompanies.map((grant: PortalCourseGrant) => (
                    <li key={grant.id} className="flex items-center gap-2.5 px-3 py-1.5 text-sm">
                      <LogoAzienda nome={grant.targetCompanyName ?? "?"} logo={grant.targetCompanyLogo} />
                      <span className="min-w-0 flex-1 truncate">{grant.targetCompanyName ?? grant.targetCompanyId}</span>
                      <span className="shrink-0 text-xs text-muted-foreground max-sm:sr-only">
                        dal {new Date(grant.grantedAt).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => revokeMutation.mutate(grant.targetCompanyId)} disabled={revokeMutation.isPending} className="h-7 shrink-0 gap-1 px-2 text-xs text-destructive hover:text-destructive">
                        {revokeMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                        Revoca
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
          </Tabs>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Chiudi
          </Button>
          {activeTab === "grant" && (
            <Button
              type="button"
              onClick={() => grantMutation.mutate()}
              disabled={
                !selectedCourseId ||
                selectedCompanyIds.size === 0 ||
                grantMutation.isPending
              }
              className="gap-2"
            >
              {grantMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Concedi a {selectedCompanyIds.size || 0}{" "}
              {selectedCompanyIds.size === 1 ? "azienda" : "aziende"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LogoAzienda({ nome, logo }: { nome: string; logo?: string | null }) {
  return (
    <Avatar className="h-6 w-6 shrink-0">
      {logo ? <AvatarImage src={logo} alt="" /> : null}
      <AvatarFallback className="bg-muted text-[10px] font-semibold text-muted-foreground">{nome.charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

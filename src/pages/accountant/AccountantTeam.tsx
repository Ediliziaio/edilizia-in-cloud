/**
 * /commercialista/team — collaboratori dello studio.
 * Mostra i membri del firm (owner, admin, collaborator, viewer).
 */

import { useQuery } from "@tanstack/react-query";
import { Loader2, ShieldCheck, User, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useSEO } from "@/hooks/useSEO";
import { supabase } from "@/integrations/supabase/client";
import { caricaProfiliPerId } from "@/lib/profilesLookup";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { InvitiTeamStudio } from "@/components/accountant/InvitiTeamStudio";
import { CaricoTeam } from "@/components/accountant/area/CaricoTeam";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";

interface TeamMemberRow {
  id: string;
  firm_id: string;
  user_id: string;
  role: string;
  status: string;
  accepted_at: string | null;
  created_at: string;
  profile: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
  } | null;
}

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  owner: { label: "Titolare", color: "bg-blue-100 text-blue-800" },
  admin: { label: "Admin", color: "bg-purple-100 text-purple-800" },
  collaborator: { label: "Collaboratore", color: "bg-slate-100 text-slate-700" },
  viewer: { label: "Lettore", color: "bg-amber-50 text-amber-800" },
};

export default function AccountantTeam() {
  useSEO({ title: "Team studio", noindex: true });
  const { data: firm } = useAccountantFirm();
  const firmId = firm?.id ?? null;

  const { data: members = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["accountant", "team", firmId],
    enabled: !!firmId,
    retry: retryAuthorizedRead,
    queryFn: async (): Promise<TeamMemberRow[]> => {
      if (!firmId) return [];
      // user_id punta ad auth.users: l'embed `profiles!…` rispondeva 400 e la
      // pagina diceva "Nessun membro nello studio" a tutti gli studi.
      const { data, error } = await supabase
        .from("accountant_firm_members")
        .select("id, firm_id, user_id, role, status, accepted_at, created_at")
        .eq("firm_id", firmId)
        .neq("status", "suspended")
        .order("created_at", { ascending: true });
      if (error) throw error;
      const righe = (data || []) as Array<Omit<TeamMemberRow, "profile">>;
      const profili = await caricaProfiliPerId(righe.map((r) => r.user_id));
      return righe.map((r) => ({ ...r, profile: profili.get(r.user_id) ?? null }));
    },
  });

  return (
    <div className="space-y-5">
      <StudioPageHeader title="Team studio" icon={Users} description="Collaboratori e inviti dello studio." />
      {firmId && <InvitiTeamStudio key={firmId} studioId={firmId} />}
      {firmId && <CaricoTeam />}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Membri dello studio</CardTitle>
          {!isLoading && !isError && <CardDescription>{members.length === 1 ? "1 persona collegata" : `${members.length} persone collegate`}</CardDescription>}
        </CardHeader>
        <CardContent className="p-0">
          {isLoading && (
            <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Caricamento...
            </div>
          )}
          {isError && <p role="alert" className="p-4 text-sm">Impossibile caricare i membri. <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button></p>}
          {!isError && !isLoading && members.length === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Nessun membro nello studio.
            </div>
          )}
          {members.length > 0 && (
            <div className="divide-y">
              {members.map((m) => {
                const roleInfo = ROLE_LABELS[m.role] ?? {
                  label: m.role,
                  color: "bg-slate-100 text-slate-700",
                };
                const name =
                  [m.profile?.first_name, m.profile?.last_name]
                    .filter(Boolean)
                    .join(" ")
                    .trim() || m.profile?.email || "Utente";
                return (
                  <div key={m.id} className="flex items-center gap-3 p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                      {name
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((p) => p[0]?.toUpperCase())
                        .join("") || <User className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {m.profile?.email ?? "—"}
                      </p>
                    </div>
                    <Badge className={roleInfo.color}>
                      <ShieldCheck className="mr-1 h-3 w-3" />
                      {roleInfo.label}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

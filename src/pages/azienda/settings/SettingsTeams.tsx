import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { caricaProfiliPerId } from "@/lib/profilesLookup";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Users, Trash2, UserPlus, Pencil, GripVertical, BarChart3 } from "lucide-react";
import {
  DndContext,
  closestCenter,
  DragOverlay,
  useSensor,
  useSensors,
  PointerSensor,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useSortable, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Team {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  leader_id: string | null;
  company_id: string;
  created_at: string;
}

interface TeamMember {
  id: string;
  team_id: string;
  user_id: string;
  role_in_team: string;
  joined_at: string;
  profile?: { first_name: string; last_name: string; email: string };
}

interface Profile {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
}

const COLORS = [
  "#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#0f766e",
  "#ec4899", "#06b6d4", "#f97316", "#1d4ed8", "#14b8a6",
];

// --- Draggable Member Item ---
function DraggableMember({ member, team, onRemove, isOverlay }: {
  member: TeamMember;
  team: Team;
  onRemove: (id: string) => void;
  isOverlay?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: member.id,
    data: { type: "member", member, teamId: team.id },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
  };

  const initials = member.profile
    ? `${member.profile.first_name?.[0] || ""}${member.profile.last_name?.[0] || ""}`.toUpperCase()
    : "?";

  return (
    <div
      ref={setNodeRef}
      style={isOverlay ? undefined : style}
      className={`flex items-center justify-between gap-2 rounded-md border p-2 bg-card ${isOverlay ? "shadow-lg ring-2 ring-primary/30" : ""}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground touch-none">
          <GripVertical className="h-4 w-4" />
        </button>
        <Avatar className="h-7 w-7">
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
        <p className="text-sm font-medium truncate">
          {member.profile ? `${member.profile.first_name} ${member.profile.last_name}` : "—"}
        </p>
      </div>
      {!isOverlay && (
        <div className="flex gap-1">
          <Button aria-label="Elimina" variant="ghost" size="icon" className="h-9 w-9 md:h-6 md:w-6 text-destructive"
            onClick={() => onRemove(member.id)}>
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      )}
    </div>
  );
}

// --- Droppable Team Container ---
function DroppableTeamZone({ teamId, children }: { teamId: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `team-drop-${teamId}`, data: { type: "team", teamId } });
  return (
    <div ref={setNodeRef} className={`min-h-[40px] space-y-2 rounded-md transition-colors ${isOver ? "bg-primary/5 ring-1 ring-primary/20" : ""}`}>
      {children}
    </div>
  );
}

// --- KPI Mini Stats ---
function TeamKpiBar({ membersCount, color }: { membersCount: number; color: string }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground px-1">
      <div className="flex items-center gap-1">
        <Users className="h-3 w-3" />
        <span>{t(membersCount === 1 ? "{membersCount} membro" : "{membersCount} membri", { membersCount })}</span>
      </div>
      <div className="flex items-center gap-1">
        <BarChart3 className="h-3 w-3" />
        <span className="font-medium" style={{ color }}>{t("Attivo")}</span>
      </div>
    </div>
  );
}

export default function SettingsTeams() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [editTeam, setEditTeam] = useState<Team | null>(null);
  const [addMemberTeamId, setAddMemberTeamId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formColor, setFormColor] = useState(COLORS[0]);
  const [formLeader, setFormLeader] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [activeDragMember, setActiveDragMember] = useState<TeamMember | null>(null);
  const [activeDragTeam, setActiveDragTeam] = useState<Team | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  // Fetch teams
  const { data: teams = [], isLoading } = useQuery({
    queryKey: ["teams", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teams")
        .select("*")
        .eq("company_id", companyId!)
        .order("name", { ascending: true });
      if (error) throw error;
      return data as Team[];
    },
  });

  // Fetch all team members with profiles
  const { data: allMembers = [] } = useQuery({
    queryKey: ["team-members", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      // team_members.user_id punta ad auth.users: l'embed `profiles(…)` rispondeva
      // 400 e la lista membri andava in errore per tutte le aziende.
      const { data, error } = await supabase
        .from("team_members")
        .select("*")
        .eq("company_id", companyId!);
      if (error) throw error;
      const righe = (data ?? []) as any[];
      const profili = await caricaProfiliPerId(righe.map((m) => m.user_id));
      return righe.map((m) => ({ ...m, profile: profili.get(m.user_id) ?? null })) as TeamMember[];
    },
  });

  // Fetch company profiles for adding members
  const { data: companyProfiles = [] } = useQuery({
    queryKey: ["company-profiles-for-teams", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, email")
        .eq("company_id", companyId!)
        .order("first_name");
      if (error) throw error;
      return data as Profile[];
    },
  });

  // Mutations
  const createMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("teams").insert({
        company_id: companyId!,
        name: formName.trim(),
        description: formDesc.trim() || null,
        color: formColor,
        leader_id: formLeader || null,
      });
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["teams"] }); setCreateOpen(false); resetForm(); toast.success(tr("Team creato")); },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editTeam) return;
      const { error } = await supabase.from("teams")
        .update({ name: formName.trim(), description: formDesc.trim() || null, color: formColor, leader_id: formLeader || null, updated_at: new Date().toISOString() })
        .eq("id", editTeam.id);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["teams"] }); setEditTeam(null); resetForm(); toast.success(tr("Team aggiornato")); },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("teams").delete().eq("id", id).eq("company_id", companyId!);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["teams"] }); queryClient.invalidateQueries({ queryKey: ["team-members"] }); toast.success(tr("Team eliminato")); },
    onError: (e: Error) => toast.error(e.message),
  });

  const addMemberMutation = useMutation({
    mutationFn: async ({ teamId, userId }: { teamId: string; userId: string }) => {
      const { error } = await supabase.from("team_members").insert({
        team_id: teamId, user_id: userId, company_id: companyId!, role_in_team: "member",
      });
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["team-members"] }); setAddMemberTeamId(null); setSelectedUserId(""); toast.success(tr("Membro aggiunto")); },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      const { error } = await supabase.from("team_members").delete().eq("id", memberId);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["team-members"] }); toast.success(tr("Membro rimosso")); },
    onError: (e: Error) => toast.error(e.message),
  });

  // Move member between teams (drag & drop)
  const moveMemberMutation = useMutation({
    mutationFn: async ({ memberId, newTeamId }: { memberId: string; newTeamId: string }) => {
      const { error } = await supabase.from("team_members")
        .update({ team_id: newTeamId, role_in_team: "member" })
        .eq("id", memberId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["team-members"] });
      queryClient.invalidateQueries({ queryKey: ["teams"] });
      toast.success(tr("Membro spostato nel nuovo team"));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function resetForm() {
    setFormName(""); setFormDesc(""); setFormColor(COLORS[0]); setFormLeader("");
  }

  function openEdit(team: Team) {
    setFormName(team.name); setFormDesc(team.description || ""); setFormColor(team.color || COLORS[0]); setFormLeader(team.leader_id || ""); setEditTeam(team);
  }

  function nomeProfilo(id: string) {
    const p = companyProfiles.find((x) => x.id === id);
    return p ? `${p.first_name} ${p.last_name}` : "—";
  }

  const getMembersForTeam = useCallback((teamId: string) => allMembers.filter((m) => m.team_id === teamId), [allMembers]);

  function getAvailableUsers(teamId: string) {
    const memberIds = getMembersForTeam(teamId).map((m) => m.user_id);
    return companyProfiles.filter((p) => !memberIds.includes(p.id));
  }

  // Drag handlers
  function handleDragStart(event: DragStartEvent) {
    const { active } = event;
    const member = allMembers.find((m) => m.id === active.id);
    if (member) {
      setActiveDragMember(member);
      const team = teams.find((t) => t.id === member.team_id);
      setActiveDragTeam(team || null);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveDragMember(null);
    setActiveDragTeam(null);

    if (!over) return;

    const member = allMembers.find((m) => m.id === active.id);
    if (!member) return;

    let targetTeamId: string | null = null;

    // Dropped on a team drop zone
    if (String(over.id).startsWith("team-drop-")) {
      targetTeamId = String(over.id).replace("team-drop-", "");
    }
    // Dropped on another member (get their team)
    else {
      const overMember = allMembers.find((m) => m.id === over.id);
      if (overMember) targetTeamId = overMember.team_id;
    }

    if (targetTeamId && targetTeamId !== member.team_id) {
      moveMemberMutation.mutate({ memberId: member.id, newTeamId: targetTeamId });
    }
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-12 text-muted-foreground">{tr("Caricamento...")}</div>;
  }

  // Global KPI
  const totalMembers = allMembers.length;
  const avgMembersPerTeam = teams.length > 0 ? (totalMembers / teams.length).toFixed(1) : "0";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{tr("Gestione Team")}</h2>
          <p className="text-muted-foreground">{tr("Crea, gestisci e trascina membri tra i team")}</p>
        </div>
        <NuovoInTestata sempre dati={{ etichetta: tr("Nuovo Team"), onClick: () => { resetForm(); setCreateOpen(true); } }}>
          <Button className="w-full sm:w-auto" onClick={() => { resetForm(); setCreateOpen(true); }}>
            <Plus className="h-4 w-4 mr-2" /> {tr("Nuovo Team")}
          </Button>
        </NuovoInTestata>
      </div>

      {/* KPI Dashboard */}
      {teams.length > 0 && (
        <div className="grid gap-2 grid-cols-3 md:gap-3">
          <Card>
            <CardContent className="py-3 px-3 flex flex-col items-start gap-1.5 md:flex-row md:items-center md:px-4 md:gap-3">
              <div className="rounded-full p-1.5 bg-primary/10 shrink-0 md:p-2"><Users className="h-4 w-4 text-primary" /></div>
              <div className="min-w-0"><p className="text-xl font-bold leading-none md:text-2xl">{teams.length}</p><p className="text-xs text-muted-foreground truncate">{tr("Team")}</p></div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3 px-3 flex flex-col items-start gap-1.5 md:flex-row md:items-center md:px-4 md:gap-3">
              <div className="rounded-full p-1.5 bg-emerald-500/10 shrink-0 md:p-2"><Users className="h-4 w-4 text-emerald-600" /></div>
              <div className="min-w-0"><p className="text-xl font-bold leading-none md:text-2xl">{totalMembers}</p><p className="text-xs text-muted-foreground truncate">{tr("Membri")}</p></div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-3 px-3 flex flex-col items-start gap-1.5 md:flex-row md:items-center md:px-4 md:gap-3">
              <div className="rounded-full p-1.5 bg-violet-500/10 shrink-0 md:p-2"><BarChart3 className="h-4 w-4 text-violet-600" /></div>
              <div className="min-w-0"><p className="text-xl font-bold leading-none md:text-2xl">{avgMembersPerTeam}</p><p className="text-xs text-muted-foreground truncate">{tr("Media")}</p></div>
            </CardContent>
          </Card>
        </div>
      )}

      {teams.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Users className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <p className="text-lg font-medium">{tr("Nessun team creato")}</p>
            <p className="text-sm text-muted-foreground mb-4">{tr("Crea il primo team per organizzare il tuo staff")}</p>
            <Button variant="outline" onClick={() => { resetForm(); setCreateOpen(true); }}>
              <Plus className="h-4 w-4 mr-2" /> {tr("Crea Team")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => {
              const members = getMembersForTeam(team.id);
              return (
                <Card key={team.id} className="relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-full h-1" style={{ backgroundColor: team.color || COLORS[0] }} />
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <div className="h-3 w-3 rounded-full" style={{ backgroundColor: team.color || COLORS[0] }} />
                        <CardTitle className="text-base">{team.name}</CardTitle>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7" aria-label={tr("Modifica team {name}", { name: team.name })} onClick={() => openEdit(team)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7 text-destructive" aria-label={tr("Elimina team {name}", { name: team.name })}><Trash2 className="h-3.5 w-3.5" /></Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{tr("Elimina team")}</AlertDialogTitle>
                              <AlertDialogDescription>{tr("Vuoi eliminare il team \"{name}\"? I membri non verranno eliminati.", { name: String(team.name ?? "") })}</AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
                              <AlertDialogAction onClick={() => deleteMutation.mutate(team.id)}>{tr("Elimina")}</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </div>
                    {team.description && <p className="text-sm text-muted-foreground mt-1">{team.description}</p>}
                    {team.leader_id && (
                      <p className="text-xs text-muted-foreground mt-1">{tr("Responsabile: {leader_id}", { leader_id: String(nomeProfilo(team.leader_id) ?? "") })}</p>
                    )}
                    <TeamKpiBar membersCount={members.length} color={team.color || COLORS[0]} />
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{tr("Membri ({n})", { n: members.length })}</span>
                      <Button variant="outline" size="sm" onClick={() => setAddMemberTeamId(team.id)}>
                        <UserPlus className="h-3.5 w-3.5 mr-1" /> {tr("Aggiungi")}
                      </Button>
                    </div>
                    <DroppableTeamZone teamId={team.id}>
                      <SortableContext items={members.map((m) => m.id)} strategy={verticalListSortingStrategy}>
                        {members.length === 0 ? (
                          <p className="text-xs text-muted-foreground text-center py-3 border border-dashed rounded-md">
                            {tr("Trascina qui un membro")}
                          </p>
                        ) : (
                          members.map((m) => (
                            <DraggableMember
                              key={m.id}
                              member={m}
                              team={team}
                              onRemove={(id) => removeMemberMutation.mutate(id)}
                            />
                          ))
                        )}
                      </SortableContext>
                    </DroppableTeamZone>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <DragOverlay>
            {activeDragMember && activeDragTeam && (
              <DraggableMember
                member={activeDragMember}
                team={activeDragTeam}
                onRemove={() => {}}
                isOverlay
              />
            )}
          </DragOverlay>
        </DndContext>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={createOpen || !!editTeam} onOpenChange={(open) => { if (!open) { setCreateOpen(false); setEditTeam(null); resetForm(); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editTeam ? tr("Modifica Team") : tr("Nuovo Team")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>{tr("Nome")}</Label>
              <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder={tr("Es. Squadra Nord")} />
            </div>
            <div>
              <Label>{tr("Descrizione")}</Label>
              <Textarea value={formDesc} onChange={(e) => setFormDesc(e.target.value)} placeholder={tr("Descrizione opzionale")} rows={2} />
            </div>
            <div>
              <Label>Responsabile</Label>
              <Select value={formLeader || "_nessuno"} onValueChange={(v) => setFormLeader(v === "_nessuno" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder={tr("Nessun responsabile")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_nessuno">{tr("Nessun responsabile")}</SelectItem>
                  {companyProfiles.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.first_name} {p.last_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Vede e lavora opportunità, contatti e appuntamenti dei membri, anche se ha «Solo i propri».")}
              </p>
            </div>
            <div>
              <Label>{tr("Colore")}</Label>
              <div className="flex gap-2 mt-1">
                {COLORS.map((c) => (
                  <button key={c} type="button"
                    className="h-7 w-7 rounded-full border-2 transition-transform hover:scale-110"
                    style={{ backgroundColor: c, borderColor: formColor === c ? "hsl(var(--foreground))" : "transparent" }}
                    onClick={() => setFormColor(c)} />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button disabled={!formName.trim() || createMutation.isPending || updateMutation.isPending}
              onClick={() => editTeam ? updateMutation.mutate() : createMutation.mutate()}>
              {editTeam ? tr("Salva") : tr("Crea")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Member Dialog */}
      <Dialog open={!!addMemberTeamId} onOpenChange={(open) => { if (!open) { setAddMemberTeamId(null); setSelectedUserId(""); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Aggiungi membro al team")}</DialogTitle>
          </DialogHeader>
          <div>
            <Label>{tr("Utente")}</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger><SelectValue placeholder={tr("Seleziona un utente")} /></SelectTrigger>
              <SelectContent>
                {addMemberTeamId && getAvailableUsers(addMemberTeamId).map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.first_name} {p.last_name} — {p.email}</SelectItem>
                ))}
                {addMemberTeamId && getAvailableUsers(addMemberTeamId).length === 0 && (
                  <SelectItem value="_none" disabled>{tr("Nessun utente disponibile")}</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button disabled={!selectedUserId || addMemberMutation.isPending}
              onClick={() => addMemberTeamId && addMemberMutation.mutate({ teamId: addMemberTeamId, userId: selectedUserId })}>
              {tr("Aggiungi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

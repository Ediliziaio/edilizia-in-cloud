import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Loader2, Plus, Pencil, Trash2, Megaphone } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { AnnuncioStriscia } from "@/components/company/AnnuncioStriscia";
import { annuncioPerAzienda, annuncioScaduto } from "@/lib/admin/annunci";
import { perInputDataOra } from "@/lib/admin/dataOraLocale";

interface Announcement {
  id: string;
  title: string;
  content: string;
  type: string;
  target_status: string;
  is_active: boolean;
  created_at: string;
  expires_at: string | null;
}

type DatiAnnuncio = Pick<Announcement, "title" | "content" | "type" | "target_status" | "is_active" | "expires_at">;

const typeLabels: Record<string, string> = { banner: "Banner", changelog: "Changelog", maintenance: "Manutenzione" };
const targetLabels: Record<string, string> = {
  all: "Tutte le aziende", trial: "Solo aziende in prova", active: "Solo aziende attive",
};
const ORDINE_TIPI = ["banner", "changelog", "maintenance"];

const quanteAziende = (n: number) => `${n} ${n === 1 ? "azienda" : "aziende"}`;

function AnnouncementForm({ initial, onSave, isPending, destinatari }: {
  initial?: Announcement;
  onSave: (data: DatiAnnuncio) => void;
  isPending: boolean;
  /** Quante aziende raggiunge un destinatario; null finché non si sa. */
  destinatari: (target: string) => number | null;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [type, setType] = useState(initial?.type ?? "banner");
  const [targetStatus, setTargetStatus] = useState(initial?.target_status ?? "all");
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);
  const [expiresAt, setExpiresAt] = useState(perInputDataOra(initial?.expires_at));
  const raggiunte = destinatari(targetStatus);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return toast.error("Inserisci un titolo");
    // Se la scadenza non è stata toccata si tiene quella salvata, secondi compresi.
    const scadenza = !expiresAt ? null
      : initial && expiresAt === perInputDataOra(initial.expires_at) ? initial.expires_at
      : new Date(expiresAt).toISOString();
    if (isActive && annuncioScaduto({ expires_at: scadenza })) {
      return toast.error("La scadenza è già passata: l'annuncio non si vedrebbe. Spostala in avanti o spegni l'annuncio.");
    }
    onSave({
      title: title.trim(), content: content.trim(), type, target_status: targetStatus,
      is_active: isActive, expires_at: scadenza,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="annuncio-titolo">Titolo</Label>
        <Input id="annuncio-titolo" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Es. Manutenzione domenica sera" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="annuncio-testo">Contenuto</Label>
        <Textarea id="annuncio-testo" value={content} onChange={(e) => setContent(e.target.value)} placeholder="Es. Dalle 22 alle 23 il gestionale non sarà raggiungibile." rows={3} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="annuncio-tipo">Tipo</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="annuncio-tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ORDINE_TIPI.map((t) => <SelectItem key={t} value={t}>{typeLabels[t]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="annuncio-destinatari">Destinatari</Label>
          <Select value={targetStatus} onValueChange={setTargetStatus}>
            <SelectTrigger id="annuncio-destinatari"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(targetLabels).map(([valore, nome]) => <SelectItem key={valore} value={valore}>{nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="annuncio-scadenza">Scadenza (facoltativa)</Label>
          <Input id="annuncio-scadenza" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>
        <div className="flex items-center gap-2 sm:pt-7">
          <Switch id="annuncio-attivo" checked={isActive} onCheckedChange={setIsActive} />
          <Label htmlFor="annuncio-attivo">In onda</Label>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Come lo vedono le aziende</p>
        <div className="overflow-hidden rounded-md border">
          <AnnuncioStriscia title={title.trim() || "Titolo"} content={content.trim()} type={type} />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {isActive
          ? raggiunte == null ? "Si vede subito dopo il salvataggio." : `Si vede subito dopo il salvataggio, per ${quanteAziende(raggiunte)}.`
          : "Resta spento: nessuno lo vede finché non lo metti in onda."}
      </p>
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {initial ? "Salva modifiche" : isActive ? "Pubblica annuncio" : "Salva spento"}
      </Button>
    </form>
  );
}

export default function Announcements() {
  const { permissions } = useSuperAdminPermissions();
  const { user, role } = useAuth();
  // Il database lascia scrivere solo il super admin: agli altri la pagina è in lettura.
  const puoScrivere = role === "super_admin";
  const queryClient = useQueryClient();
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [daEliminare, setDaEliminare] = useState<Announcement | null>(null);

  const { data: announcements = [], isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.admin.announcements,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_announcements")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Announcement[];
    },
    staleTime: 5 * 60 * 1000,
    enabled: permissions.can_view_platform_stats,
  });

  const { data: aziende } = useQuery({
    queryKey: [...queryKeys.admin.announcements, "stati-aziende"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id, status").range(0, 999);
      if (error) throw error;
      return data;
    },
    staleTime: 5 * 60 * 1000,
    enabled: puoScrivere,
  });
  const destinatari = (target: string) =>
    aziende ? aziende.filter((c) => annuncioPerAzienda({ target_status: target }, c.status)).length : null;

  const aggiornaElenchi = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.announcements });
    queryClient.invalidateQueries({ queryKey: queryKeys.platformAnnouncements });
  };

  const createMutation = useMutation({
    mutationFn: async (data: DatiAnnuncio) => {
      if (!user) throw new Error("Utente non autenticato");
      const { error } = await supabase
        .from("platform_announcements")
        .insert({ ...data, created_by: user.id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Annuncio creato");
      setCreateOpen(false);
      aggiornaElenchi();
    },
    onError: () => toast.error("Errore nella creazione"),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, ...data }: Partial<DatiAnnuncio> & { id: string }) => {
      const { data: salvato, error } = await supabase
        .from("platform_announcements")
        .update(data)
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      // Zero righe = annuncio già eliminato o permesso mancante: non è un salvataggio riuscito.
      if (!salvato) throw new Error("Annuncio non trovato");
    },
    onSuccess: () => {
      toast.success("Annuncio aggiornato");
      setEditingAnnouncement(null);
      aggiornaElenchi();
    },
    onError: () => toast.error("Errore nell'aggiornamento"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data: eliminato, error } = await supabase
        .from("platform_announcements")
        .delete()
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!eliminato) throw new Error("Annuncio non trovato");
    },
    onSuccess: () => {
      toast.success("Annuncio eliminato");
      aggiornaElenchi();
    },
    onError: () => toast.error("Errore nell'eliminazione"),
  });

  if (!permissions.can_view_platform_stats) return <AccessDenied />;

  // Riepilogo in alto: cosa è in onda adesso e cosa è fermo.
  const scaduto = annuncioScaduto;
  const inOnda = announcements.filter((a) => a.is_active && !scaduto(a)).length;
  const scaduti = announcements.filter((a) => scaduto(a)).length;
  const spenti = announcements.filter((a) => !a.is_active && !scaduto(a)).length;
  const gruppiAnnunci = [...new Set([...ORDINE_TIPI, ...announcements.map((a) => a.type)])]
    .map((type) => ({ type, items: announcements.filter((a) => a.type === type) }))
    .filter((g) => g.items.length > 0);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-4">
        <p className="text-sm">Non riesco a leggere gli annunci.</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="hidden md:block">
          <h1 className="text-2xl font-bold text-foreground">Annunci</h1>
          <p className="text-muted-foreground">Gestisci banner, changelog e avvisi di manutenzione</p>
        </div>
        {puoScrivere && <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" />Nuovo annuncio</Button>}
      </div>

      {announcements.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { etichetta: "In onda ora", valore: inOnda, tono: inOnda > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground" },
            { etichetta: "Spenti", valore: spenti, tono: "text-foreground" },
            { etichetta: "Scaduti", valore: scaduti, tono: scaduti > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground" },
            { etichetta: "Totale", valore: announcements.length, tono: "text-foreground" },
          ].map((k) => (
            <div key={k.etichetta} className="rounded-lg border bg-card p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{k.etichetta}</p>
              <p className={`text-2xl font-semibold tabular-nums leading-tight ${k.tono}`}>{k.valore}</p>
            </div>
          ))}
        </div>
      )}

      {announcements.length === 0 ? (
        // Stato vuoto utile: cosa si può pubblicare e dove lo vedono le aziende.
        <Card>
          <CardContent className="py-8 space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-muted p-2.5"><Megaphone className="h-5 w-5 text-muted-foreground" /></div>
              <div>
                <p className="font-medium">Nessun annuncio per ora</p>
                <p className="text-sm text-muted-foreground">Un annuncio compare in alto nel gestionale delle aziende che scegli.</p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-sm font-medium">Banner</p>
                <p className="text-xs text-muted-foreground">Una novità, una promozione, un invito a un webinar.</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-sm font-medium">Changelog</p>
                <p className="text-xs text-muted-foreground">Cosa è cambiato nell'ultima versione.</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-sm font-medium">Manutenzione</p>
                <p className="text-xs text-muted-foreground">Un fermo programmato, con la scadenza che lo toglie da solo.</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Puoi mandarlo a tutte le aziende, solo a quelle in prova o solo a quelle attive, e vedere l'anteprima prima di pubblicarlo.
            </p>
            {puoScrivere && <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" />Crea il primo annuncio</Button>}
          </CardContent>
        </Card>
      ) : (
        // Raggruppati per tipo (banner / changelog / manutenzione), due colonne su schermo largo.
        <div className="space-y-5">
          {gruppiAnnunci.map((g) => (
          <section key={g.type} className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">
              {typeLabels[g.type] || g.type} <span className="font-normal">· {g.items.length}</span>
            </h2>
          <div className="grid gap-3 lg:grid-cols-2">
          {g.items.map((a) => (
            <Card key={a.id}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Megaphone className="h-4 w-4 text-muted-foreground shrink-0" />
                      <h3 className="font-semibold">{a.title}</h3>
                      <Badge variant={a.is_active && !scaduto(a) ? "default" : "secondary"} className="text-xs">
                        {scaduto(a) ? "Scaduto" : a.is_active ? "In onda" : "Spento"}
                      </Badge>
                      <Badge variant="outline" className="text-xs">{targetLabels[a.target_status] || a.target_status}</Badge>
                    </div>
                    {a.content && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{a.content}</p>}
                    <p className="text-xs text-muted-foreground">
                      Creato il {format(new Date(a.created_at), "d MMM yyyy HH:mm", { locale: it })}
                      {a.expires_at && ` · Scade il ${format(new Date(a.expires_at), "d MMM yyyy HH:mm", { locale: it })}`}
                    </p>
                  </div>
                  {puoScrivere && (
                    <div className="flex items-center gap-1">
                      {!scaduto(a) && (
                        <Switch
                          checked={a.is_active}
                          aria-label={`In onda ${a.title}`}
                          disabled={updateMutation.isPending}
                          onCheckedChange={(is_active) => updateMutation.mutate({ id: a.id, is_active })}
                        />
                      )}
                      <Button size="icon" variant="ghost" aria-label={`Modifica ${a.title}`} onClick={() => setEditingAnnouncement(a)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Elimina ${a.title}`} onClick={() => setDaEliminare(a)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          </div>
          </section>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuovo annuncio</DialogTitle>
            <DialogDescription>Una striscia in alto nel gestionale delle aziende. Ognuno può chiuderla.</DialogDescription>
          </DialogHeader>
          <AnnouncementForm destinatari={destinatari} onSave={(d) => createMutation.mutate(d)} isPending={createMutation.isPending} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingAnnouncement} onOpenChange={(open) => !open && setEditingAnnouncement(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Modifica annuncio</DialogTitle>
            <DialogDescription>Se cambi titolo o testo, lo rivede anche chi lo aveva chiuso.</DialogDescription>
          </DialogHeader>
          {editingAnnouncement && (
            <AnnouncementForm
              key={editingAnnouncement.id}
              initial={editingAnnouncement}
              destinatari={destinatari}
              onSave={(d) => updateMutation.mutate({ id: editingAnnouncement.id, ...d })}
              isPending={updateMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daEliminare} onOpenChange={(open) => !open && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare l'annuncio?</AlertDialogTitle>
            <AlertDialogDescription>
              «{daEliminare?.title}» sparisce dal gestionale delle aziende e non si può recuperare. Per toglierlo solo per ora, spegnilo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => daEliminare && deleteMutation.mutate(daEliminare.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

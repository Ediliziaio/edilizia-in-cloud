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
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { InterruttoreConferma } from "@/components/admin/InterruttoreConferma";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useIsMobile } from "@/hooks/use-mobile";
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

const dataOra = (quando: string) => format(new Date(quando), "d MMM yyyy HH:mm", { locale: it });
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
  const telefono = useIsMobile();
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
  // Prima i banner, poi il changelog, poi la manutenzione; i più recenti in cima al loro gruppo.
  const posto = (tipo: string) => { const i = ORDINE_TIPI.indexOf(tipo); return i < 0 ? ORDINE_TIPI.length : i; };
  const righe = [...announcements].sort((a, b) => posto(a.type) - posto(b.type));

  const statoDi = (a: Announcement) => (
    <Stato tono={scaduto(a) ? "attenzione" : a.is_active ? "buono" : "spento"}>
      {scaduto(a) ? "Scaduto" : a.is_active ? "In onda" : "Spento"}
    </Stato>
  );
  const interruttore = (a: Announcement) => puoScrivere && !scaduto(a) && (
    <InterruttoreConferma acceso={a.is_active} nome={`In onda ${a.title}`} disabled={updateMutation.isPending}
      onConferma={(is_active) => updateMutation.mutate({ id: a.id, is_active })}
      testo={(acceso) => {
        const quante = destinatari(a.target_status);
        return {
          titolo: acceso ? `Mettere in onda «${a.title}»?` : `Spegnere «${a.title}»?`,
          chi: `${(targetLabels[a.target_status] || a.target_status).toLocaleLowerCase("it-IT")}${quante == null ? "" : `, ${quanteAziende(quante)}`}.`,
          effetto: acceso ? "l’annuncio compare subito in alto nel loro gestionale." : "l’annuncio sparisce dal loro gestionale. Resta qui e si può riaccendere.",
          conferma: acceso ? "Metti in onda" : "Spegni",
        };
      }} />
  );
  const azioni = (a: Announcement) => puoScrivere && (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifica ${a.title}`} title="Modifica" onClick={() => setEditingAnnouncement(a)}><Pencil className="h-3.5 w-3.5" /></Button>
      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Elimina ${a.title}`} title="Elimina" onClick={() => setDaEliminare(a)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
    </div>
  );

  return (
    <PaginaAzienda titolo="Annunci" icona={Megaphone}
      nuovo={puoScrivere && !isLoading && !isError ? { etichetta: "Nuovo annuncio", breve: "Nuovo", onClick: () => setCreateOpen(true) } : undefined}>
      {isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-3">
          <p className="text-sm">Non riesco a leggere gli annunci.</p>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      ) : announcements.length === 0 ? (
        // Stato vuoto utile: cosa si può pubblicare e dove lo vedono le aziende.
        <Card>
          <CardContent className="space-y-3 p-4">
            <div>
              <p className="text-sm font-semibold">Nessun annuncio per ora</p>
              <p className="text-sm text-muted-foreground">Un annuncio compare in alto nel gestionale delle aziende che scegli.</p>
            </div>
            <dl className="grid gap-3 md:grid-cols-3">
              {[
                ["Banner", "Una novità, una promozione, un invito a un webinar."],
                ["Changelog", "Cosa è cambiato nell'ultima versione."],
                ["Manutenzione", "Un fermo programmato, con la scadenza che lo toglie da solo."],
              ].map(([tipo, spiega]) => (
                <div key={tipo} className="rounded-lg border p-3"><dt className="text-sm font-medium">{tipo}</dt><dd className="text-xs text-muted-foreground">{spiega}</dd></div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">
              Puoi mandarlo a tutte le aziende, solo a quelle in prova o solo a quelle attive, e vedere l'anteprima prima di pubblicarlo.
            </p>
            {puoScrivere && <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}><Plus className="mr-1.5 h-3.5 w-3.5" />Crea il primo annuncio</Button>}
          </CardContent>
        </Card>
      ) : <>
        <NumeriPagina numeri={[
          { nome: "In onda ora", valore: inOnda },
          { nome: "Spenti", valore: spenti },
          { nome: "Scaduti", valore: scaduti, tono: scaduti > 0 ? "attenzione" : "neutro" },
          { nome: "Totale", valore: announcements.length },
        ]} />
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {telefono ? (
              <ul className="divide-y">
                {righe.map((a) => (
                  <li key={a.id} className="space-y-1 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="min-w-0 text-sm font-medium">{a.title}</h2>
                      <div className="flex shrink-0 items-center gap-2">{statoDi(a)}{interruttore(a)}</div>
                    </div>
                    {a.content && <p className="whitespace-pre-line break-words text-xs text-muted-foreground">{a.content}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        {typeLabels[a.type] || a.type} · {targetLabels[a.target_status] || a.target_status} · Creato il {dataOra(a.created_at)}{a.expires_at && ` · Scade il ${dataOra(a.expires_at)}`}
                      </p>
                      {azioni(a)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Titolo</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Stato</TableHead>
                    {puoScrivere && <TableHead>In onda</TableHead>}
                    <TableHead>Destinatari</TableHead>
                    <TableHead>Testo</TableHead>
                    <TableHead>Creato il</TableHead>
                    <TableHead>Scade il</TableHead>
                    {puoScrivere && <TableHead className="sticky right-0 bg-slate-50 dark:bg-card"><span className="sr-only">Azioni</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {righe.map((a) => (
                    <TableRow key={a.id} className="whitespace-nowrap">
                      <TableCell className="max-w-72 truncate font-medium" title={a.title}>{a.title}</TableCell>
                      <TableCell>{typeLabels[a.type] || a.type}</TableCell>
                      <TableCell>{statoDi(a)}</TableCell>
                      {puoScrivere && <TableCell>{interruttore(a) || "—"}</TableCell>}
                      <TableCell>{targetLabels[a.target_status] || a.target_status}</TableCell>
                      <TableCell className="max-w-96 truncate text-muted-foreground" title={a.content || undefined}>{a.content || "—"}</TableCell>
                      <TableCell className="tabular-nums">{dataOra(a.created_at)}</TableCell>
                      <TableCell className="tabular-nums">{a.expires_at ? dataOra(a.expires_at) : "—"}</TableCell>
                      {puoScrivere && <TableCell className="sticky right-0 bg-card">{azioni(a)}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </>}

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
    </PaginaAzienda>
  );
}

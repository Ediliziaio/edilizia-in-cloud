import { CampaignInsights } from "./CampaignInsights";
import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { useMemo, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDebounce } from "@/hooks/useDebounce";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmailCampaignsPaginated } from "@/hooks/useEmailCampaignsPaginated";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent,
  DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Copy,
  Folder,
  FolderInput, FolderPlus,
  MoreHorizontal,
  Pencil,
  Search,
  Send, Trash2,
} from "lucide-react";
import { CampaignCreateDropdown } from "./CampaignCreateDropdown";
import { CampaignDetailDialog } from "./CampaignDetailDialog";
import { CreateFolderDialog } from "./CreateFolderDialog";
import { useEmailMarketingBase } from "./useEmailMarketingBase";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { format } from "date-fns";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const STATUS_BADGE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; className?: string;
  }> = {
  // La bozza è la più quieta (prima era il badge più scuro della pagina); la
  // pianificata in blu, perché è quella che partirà da sola.
  draft: { label: "Bozza", variant: "outline", className: "text-muted-foreground" },
  scheduled: { label: "Pianificata", variant: "outline", className: "border-blue-300 text-blue-700 dark:border-blue-800 dark:text-blue-300" },
  sending: { label: "In invio", variant: "default", className: "bg-amber-500 hover:bg-amber-600 text-white border-0 animate-pulse" },
  sent: { label: "Inviata", variant: "default", className: "bg-green-700 hover:bg-green-700 text-white border-0" },
  failed: { label: "Fallita", variant: "destructive" },
  paused: { label: "In pausa", variant: "outline", className: "border-amber-400 text-amber-600" },
  completed: { label: "Completata", variant: "default", className: "bg-green-700 hover:bg-green-700 text-white border-0" },
};

/** Chip di stato: «Inviate» comprende anche le completate (per l'utente è lo stesso). */
const FILTRI_STATO = [
  ["all", "Tutte"], ["draft", "Bozze"], ["scheduled", "Pianificate"],
  ["sending", "In invio"], ["sent", "Inviate"], ["failed", "Fallite"],
] as const;

/** Campagne già partite: aprendole si guardano i risultati, non l'editor. */
const GIA_PARTITE = new Set(["sent", "sending", "completed"]);

/** «120 inviate · 3 non partite» per chi è partita, «—» per il resto. */
function esitoInvio(c: { status: string; sent_count?: number | null; failed_count?: number | null; total_recipients?: number | null;
  }, t: (testo: string, valori?: Record<string, string | number>) => string): string {
  if (c.status === "sending") {
    const tot = c.total_recipients ?? 0;
    return tot > 0 ? t("in corso · {inviate} di {totale}", { inviate: (c.sent_count ?? 0).toLocaleString(intlCampo()), totale: tot.toLocaleString(intlCampo()) }) : t("in corso");
  }
  if (!GIA_PARTITE.has(c.status) && c.status !== "failed") return "—";
  const inviate = c.sent_count ?? 0;
  const fallite = c.failed_count ?? 0;
  const pezzi = [t("{n} inviate", { n: inviate.toLocaleString(intlCampo()) })];
  if (fallite > 0) {
    pezzi.push(t("{n} non partite", { n: fallite.toLocaleString(intlCampo()) }));
  }
  return pezzi.join(" · ");
}

export function EmailCampaignsTab() {
  const t = useT();
  const access = useMarketingEmailAccess();
  // Telefono: le campagne si guardano (stato e risultati); crearle e
  // modificarle (editor e builder a blocchi) si fa da computer o tablet.
  const isMobile = useIsMobile();
  const { effectiveCompany: company, user } = useAuth();
  const navigate = useNavigate();
  const emailBase = useEmailMarketingBase();
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput, 350);
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<Array<{ id: string | null; name: string }>>([
    { id: null, name: "Home" },
  ]);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(10);

  // Rename dialog
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Move to folder dialog
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [moveFolderId, setMoveFolderId] = useState<string | null>(null);

  // Campaign results drill-down dialog
  const [detailTarget, setDetailTarget] = useState<{ id: string; name: string } | null>(null);

  // La pagina torna alla prima dove cambiano i filtri (ricerca, stato,
  // cartella), non in un effetto: così non si ridisegna due volte.

  // Una sola lista. Le sezioni «Campagne di flusso» e «Azione in blocco»
  // filtravano su tipi che nessuna schermata crea (24/09/2026): erano sempre
  // vuote. I flussi stanno in Automazioni.
  const { data: campaignData, isLoading, isError, refetch } = useEmailCampaignsPaginated(
    company?.id,
    { search, category: "all", folderId: currentFolderId, status: statusFilter },
    { page, perPage }
  );

  const campaigns = campaignData?.data ?? [];
  const totalCount = campaignData?.total ?? 0;

  const { data: folders = [] } = useQuery({
    queryKey: [
      ...queryKeys.emailFolders.byType(company?.id, "campaign"),
      access.key,
    ],
    enabled: !!company?.id && access.list,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_folders")
        .select("id, name, parent_id")
        .eq("company_id", company!.id)
        .eq("folder_type", "campaign");
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const createFolderMut = useMutation({
    mutationFn: async (name: string) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      const { error } = await supabase.from("email_folders").insert({
        company_id: company!.id,
        name,
        folder_type: "campaign",
        parent_id: currentFolderId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Cartella creata"));
      qc.invalidateQueries({ queryKey: queryKeys.emailFolders.all });
      setFolderDialogOpen(false);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const [scheduled, setScheduled] = useState<(typeof campaigns)[number] | null>(null);
  const withdraw = useMutation({
    mutationFn: async (row: (typeof campaigns)[number]) => {
      if (!company?.id || !row.updated_at) throw new Error(t("La riga è cambiata durante la verifica. Aggiorna e riprova."));
      const { data, error } = await supabase.from("email_campaigns")
        .update({ status: "draft", scheduled_at: null, send_mode: "immediate" })
        .eq("id", row.id)
        .eq("company_id", company.id)
        .eq("status", "scheduled")
        .eq("updated_at", row.updated_at)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("La riga è cambiata durante la verifica. Aggiorna e riprova."));
    },
    onSuccess: () => toast.success(t("Bozza")),
    onError: (error: Error) => toast.error(error.message),
    onSettled: (_, __, row) => {
      setScheduled(null);
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.sendSettings(row.id) });
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.detail(row.id) });
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.builder(row.id) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      const { error } = await supabase
        .from("email_campaigns")
        .delete()
        .neq("status", "sending")
        .eq("id", id)
        .eq("company_id", company.id).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Campagna eliminata"));
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      setDeleteTarget(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (riga: { id: string }) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id || !user?.id) {
        throw new Error("Sessione non disponibile");
      }
      // La riga della lista non ha pubblico, A/B e tracciamento (la lista non
      // li carica): copiandola da lì la copia perdeva a chi mandare. Si rilegge
      // la campagna intera.
      const { data: campaign, error: readError } = await supabase
        .from("email_campaigns")
        .select("*")
        .eq("id", riga.id)
        .eq("company_id", company.id)
        .single();
      if (readError) throw readError;
      const { error } = await supabase.from("email_campaigns").insert({
        company_id: company!.id,
        created_by: user!.id,
        name: `Copia di ${campaign.name}`,
        status: "draft",
        type: campaign.type,
        html_content: campaign.html_content,
        subject: campaign.subject,
        preview_text: campaign.preview_text,
        sender_name: campaign.sender_name,
        sender_email: campaign.sender_email,
        folder_id: campaign.folder_id,
        json_content: campaign.json_content,
        // Advanced settings (Bug 4 fix)
        attachment_manifest: campaign.attachment_manifest ?? [],
        segment_json: campaign.segment_json,
        recipient_filter: campaign.recipient_filter ?? {},
        ab_html_content_b: campaign.ab_html_content_b ?? null,
        ab_test_enabled: campaign.ab_test_enabled ?? false,
        ab_subject_b: campaign.ab_subject_b,
        ab_split_percent: campaign.ab_split_percent ?? 50,
        ab_winner_criteria: campaign.ab_winner_criteria ?? "open_rate",
        ab_test_duration_hours: campaign.ab_test_duration_hours ?? 4,
        track_clicks: campaign.track_clicks ?? false,
        utm_tracking: campaign.utm_tracking ?? false,
        auto_tag: campaign.auto_tag ?? false,
        resend_to_unopened: campaign.resend_to_unopened ?? false,
        template_id: campaign.template_id ?? null,
        // la copia è una bozza: niente scheduling ereditato (prima restava
        // send_mode="scheduled" senza data → tab Programma incoerente)
        send_mode: "immediate",
        scheduled_at: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Campagna duplicata"));
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const renameMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      const { error } = await supabase
        .from("email_campaigns")
        .update({ name })
        .eq("id", id)
        .eq("company_id", company.id).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Campagna rinominata"));
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      setRenameTarget(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const moveMutation = useMutation({
    mutationFn: async ({ id, folder_id }: { id: string; folder_id: string | null }) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      const { error } = await supabase
        .from("email_campaigns")
        .update({ folder_id })
        .eq("id", id)
        .eq("company_id", company.id).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Campagna spostata"));
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      setMoveTarget(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const currentFolders = useMemo(() => folders.filter((f: any) => f.parent_id === currentFolderId), [folders, currentFolderId]);

  const totalPages = Math.ceil(totalCount / perPage);
  const showing = totalCount > 0
    ? `${page * perPage + 1} - ${
      Math.min((page + 1) * perPage, totalCount)
    } di ${totalCount}`
    : "";

  const navigateToFolder = (folderId: string, folderName: string) => {
    setCurrentFolderId(folderId);
    setFolderPath([...folderPath, { id: folderId, name: folderName }]);
    setPage(0);
  };

  const navigateToBreadcrumb = (index: number) => {
    const newPath = folderPath.slice(0, index + 1);
    setFolderPath(newPath);
    setCurrentFolderId(newPath[newPath.length - 1].id);
    setPage(0);
  };

  const filtriAttivi = !!search.trim() || statusFilter !== "all";
  const dentroCartella = folderPath.length > 1;
  const azzeraFiltri = () => { setSearchInput(""); setStatusFilter("all"); setPage(0); };

  if (access.loading) return <p>{t("Caricamento...")}</p>;
  if (!access.list) return <p>{t("Accesso negato")}</p>;

  return (
    <div className="space-y-4">
      {/* Una riga sola: ricerca, stato, azioni. Pagina e scheda dicono già
          «Email Marketing › Campagne»: un terzo titolo spingeva giù la tabella. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] max-w-sm flex-1 max-md:max-w-none max-md:basis-full">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder={t("Cerca in tutte le cartelle…")} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); setPage(0); }} />
        </div>
        {company?.id && access.results && <CampaignInsights companyId={company.id} onResult={row=>setDetailTarget({id:row.id,name:row.name})} />}
        {/* Tra 768 e 1280 le sei pillole non stavano in riga con ricerca e
            bottoni (i bottoni finivano su una riga tutta loro): lì lo stato si
            sceglie da un menu. Sul telefono e da 1280 restano le pillole. */}
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(0); }}>
          <SelectTrigger className="hidden h-10 w-[150px] shrink-0 md:flex xl:hidden" aria-label={t("Stato")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FILTRI_STATO.map(([v, lbl]) => (
              <SelectItem key={v} value={v}>{v === "all" ? t("Tutti gli stati") : t(lbl)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex flex-wrap items-center gap-1.5 md:hidden xl:flex max-md:-mx-3 max-md:w-[calc(100%+1.5rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:px-3 max-md:scrollbar-none">
          {FILTRI_STATO.map(([v, lbl]) => (
            <button
              key={v}
              type="button"
              onClick={() => { setStatusFilter(v); setPage(0); }}
              className={`tap-compact rounded-full border px-3 py-1 text-xs transition-colors max-md:shrink-0 max-md:py-1.5 ${
                statusFilter === v
                  ? "border-[color:var(--scelta-bordo)] bg-[color:var(--scelta-fondo)] font-semibold text-[color:var(--scelta-testo)]"
                  : "text-muted-foreground hover:bg-muted/50"
              }`}
            >
              {t(lbl)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2 max-md:hidden">
          {/* Sotto 1280 solo l'icona: la scritta mandava a capo la riga. */}
          <Button variant="outline" size="sm"
            disabled={!access.edit}
            onClick={() => setFolderDialogOpen(true)} title={t("Crea cartella")} aria-label={t("Crea cartella")}>
            <FolderPlus className="h-4 w-4 xl:mr-1" />{" "}
            <span className="hidden xl:inline">{t("Crea cartella")}</span>
          </Button>
          <CampaignCreateDropdown />
        </div>
      </div>

      {/* Il percorso serve solo dentro una cartella: in Home diceva «Home» e basta. */}
      {dentroCartella && (
        <div className="flex items-center gap-1 text-sm">
          {folderPath.map((fp, i) => (
            <div key={i} className="flex items-center gap-1">
              {i > 0 && (
                <ChevronRight className="h-3 w-3 text-muted-foreground" />
              )}
              <button
                onClick={() => navigateToBreadcrumb(i)}
                className={`hover:underline ${
                  i === folderPath.length - 1
                    ? "font-medium text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                {fp.name}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Subfolders */}
      {currentFolders.length > 0 && !search.trim() && (
        <div className="flex flex-wrap gap-2">
          {currentFolders.map((f: any) => (
            <Button key={f.id} variant="outline" size="sm" onClick={() => navigateToFolder(f.id, f.name)}>
              <Folder className="mr-1 h-4 w-4" /> {f.name}
            </Button>
          ))}
        </div>
      )}

      {/* Table */}
      {isError ? (
        <div role="alert" className="p-6 text-center"><Button variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button></div>
      ) : isLoading ? (
        <div className="py-12 text-center text-muted-foreground">{t("Caricamento...")}</div>
      ) : campaigns.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <Send aria-hidden="true" className="eic-icona-vuoto" />
            {filtriAttivi ? (
              <>
                <p className="font-medium text-foreground">{t("Nessuna campagna con questi filtri")}</p>
                <Button variant="outline" size="sm" onClick={azzeraFiltri}>{t("Mostra tutte")}</Button>
              </>
            ) : dentroCartella ? (
              <p className="font-medium text-foreground">{t("Questa cartella è vuota")}</p>
            ) : (
              <>
                <p className="text-lg font-bold text-[color:var(--blu)] max-md:text-sm">{t("Ancora nessuna campagna")}</p>
                {isMobile ? (
                  <p className="text-[11px] text-muted-foreground">{t("si crea da computer o tablet")}</p>
                ) : (
                  <>
                    <p className="max-w-md text-sm text-muted-foreground">
                      {t("Scegli a chi scrivere, prepara il messaggio e mandalo subito o pianificalo: la trovi qui con i risultati.")}
                    </p>
                    <CampaignCreateDropdown variant="outline" />
                  </>
                )}
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Da tablet righe più basse: titolo su una riga (intero nel tooltip)
              e meno margine verticale; erano alte 93px per due righe di titolo. */}
          <Table wrapperClassName="rounded-xl border bg-card" className="md:[&_td]:py-3">
            <TableHeader>
              <TableRow>
                <TableHead>{t("Titolo")}</TableHead>
                <TableHead>{t("Stato")}</TableHead>
                <TableHead>{t("Invio")}</TableHead>
                {/* Date su una riga (a 1024 andavano a capo in tre: «31 lug / 2026 /
                    07:36») e «Ultima modifica» solo da 1280, per lasciare spazio al titolo. */}
                <TableHead className="whitespace-nowrap">{t("Data di invio")}</TableHead>
                <TableHead className="whitespace-nowrap md:max-xl:hidden">{t("Ultima modifica")}</TableHead>
                <TableHead className="w-10 max-md:hidden" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.map((c: any) => {
                const badge = STATUS_BADGE[c.status] || { label: c.status, variant: "secondary" as const, className: "" };
                // Solo per le bozze: su una campagna già partita «da completare» non ha senso.
                const isIncomplete = c.status === "draft" && (!c.subject || !c.html_content);
                const partita = GIA_PARTITE.has(c.status);
                // Quando è partita: data vera di invio; prima: quella pianificata.
                const dataInvio = partita ? (c.sent_at ?? c.scheduled_at) : c.scheduled_at;
                return (
                  <TableRow
                    key={c.id}
                    tabIndex={partita || !isMobile ? 0 : undefined}
                    onKeyDown={event => {
                      if (event.key === "Enter" && event.target === event.currentTarget) event.currentTarget.click();
                    }}
                    className={partita || !isMobile ? "cursor-pointer" : undefined}
                    onClick={() => partita
                      ? access.results && setDetailTarget({ id: c.id, name: c.name })
                      : isMobile
                        ? undefined
                        : navigate(
                            `${emailBase}/campagna/${c.id}/${
                              c.json_content ? "builder" : "editor"
                            }`,
                          )}
                  >
                    <TableCell className="font-medium">
                      <div className="flex flex-col gap-1">
                        <span className="md:line-clamp-1" title={c.name}>{c.name}</span>
                        {c.subject && (
                            <span className="text-xs font-normal text-muted-foreground line-clamp-1">{c.subject}</span>
                          )}
                        {isIncomplete && (
                          <span className="text-xs font-normal text-amber-700 dark:text-amber-400">{t("Da completare prima dell'invio")}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={badge.variant} className={badge.className}>{t(badge.label)}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {c.status === "scheduled" && !isMobile ? (
                        <Button size="sm" variant="outline" onClick={event => {
                          event.stopPropagation();
                          setScheduled(c);
                        }}>{t("Riporta in bozza")}</Button>
                      ) : c.status === "draft" && c.html_content && !isMobile ? (
                        <Link className="inline-flex items-center gap-1 text-primary hover:underline"
                          onClick={event => event.stopPropagation()}
                          to={`${emailBase}/campagna/${c.id}/impostazioni`}>
                          <Send className="h-3.5 w-3.5" />{t("Rivedi e invia")}
                        </Link>
                      ) : esitoInvio(c, t)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {dataInvio ? format(new Date(dataInvio), "dd MMM yyyy HH:mm", { locale: dateFnsCampo() }) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground md:max-xl:hidden">
                      {format(new Date(c.updated_at), "dd MMM yyyy", { locale: dateFnsCampo() })}
                    </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()} className="max-md:hidden">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button aria-label={t("Azioni") + " · " + c.name} size="icon" variant="ghost"><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {["sent", "sending", "completed"].includes(c.status) && (
                              <>
                                <DropdownMenuItem
                                  disabled={!access.results}
                                  onClick={() => setDetailTarget({ id: c.id, name: c.name })}>
                                  <BarChart3 className="h-4 w-4 mr-2" /> {" "}
                                  {t("Risultati")}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                              </>
                            )}
                            <DropdownMenuItem
                              disabled={!access.edit}
                              onClick={() => { setRenameTarget({ id: c.id, name: c.name }); setRenameValue(c.name); }}>
                              <Pencil className="h-4 w-4 mr-2" /> {" "}
                              {t("Rinomina")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={!access.edit}
                              onClick={() => duplicateMutation.mutate(c)}>
                              <Copy className="h-4 w-4 mr-2" /> {t("Duplica")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={!access.edit}
                              onClick={() => { setMoveTarget(c.id); setMoveFolderId(c.folder_id || null); }}>
                              <FolderInput className="h-4 w-4 mr-2" />{" "}
                              {t("Sposta in cartella")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive"
                              disabled={!access.edit || c.status === "sending"}
                              onClick={() => setDeleteTarget(c.id)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" /> {t("Elimina")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {/* Pagination: con dieci campagne o meno è solo rumore. */}
            {totalCount > 10 && (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>{showing}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" /> {t("Precedente")}
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
                  {t("Successivo")} <ChevronRight className="h-4 w-4" />
                </Button>
                <Select value={String(perPage)} onValueChange={(v) => { setPerPage(Number(v)); setPage(0); }}>
                  <SelectTrigger className="w-[100px] h-8"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">{t("10 / pagina")}</SelectItem>
                    <SelectItem value="25">{t("25 / pagina")}</SelectItem>
                    <SelectItem value="50">{t("50 / pagina")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            )}
          </>
        )}

      <CreateFolderDialog
        open={folderDialogOpen}
        onOpenChange={setFolderDialogOpen}
        onConfirm={(name) => createFolderMut.mutate(name)}
        isPending={createFolderMut.isPending}
      />

      <CampaignDetailDialog
        campaignId={detailTarget?.id ?? null}
        campaignName={detailTarget?.name}
        onClose={() => setDetailTarget(null)}
      />

      <AlertDialog open={!!scheduled} onOpenChange={open => {
        if (!open && !withdraw.isPending) setScheduled(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Riporta in bozza")}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {scheduled?.name} · {t("Pianificata")} {scheduled?.scheduled_at &&
                format(new Date(scheduled.scheduled_at), "dd MMM yyyy HH:mm", { locale: dateFnsCampo() })}
              {" → "}{t("Bozza")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={withdraw.isPending}>{t("Annulla")}</AlertDialogCancel>
            <Button disabled={!scheduled || withdraw.isPending}
              onClick={() => scheduled && withdraw.mutate(scheduled)}>{t("Riporta in bozza")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina campagna")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sei sicuro di voler eliminare questa campagna? L'azione non può essere annullata e verrà applicata solo ai dati della tua azienda.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
              disabled={!access.edit || deleteMutation.isPending}
            >
              {deleteMutation.isPending ? t("Eliminazione...") : t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rename dialog */}
      <Dialog open={!!renameTarget} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Rinomina campagna")}</DialogTitle>
          </DialogHeader>
          <div>
            <Label>{t("Nome")}</Label>
            <Input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && renameValue.trim() && renameTarget) {
                  renameMutation.mutate({ id: renameTarget.id, name: renameValue.trim() });
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>{t("Annulla")}</Button>
            <Button
              onClick={() => renameTarget && renameMutation.mutate({ id: renameTarget.id, name: renameValue.trim() })}
              disabled={!access.edit || !renameValue.trim() || renameMutation.isPending}
            >
              {renameMutation.isPending ? t("Salvataggio...") : t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move to folder dialog */}
      <Dialog open={!!moveTarget} onOpenChange={(open) => !open && setMoveTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Sposta in cartella")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("Cartella di destinazione")}</Label>
            <Select value={moveFolderId || "__home__"} onValueChange={(v) => setMoveFolderId(v === "__home__" ? null : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__home__">{t("Home (nessuna cartella)")}</SelectItem>
                {folders.map((f: any) => (
                  <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveTarget(null)}>{t("Annulla")}</Button>
            <Button
              onClick={() => moveTarget && moveMutation.mutate({ id: moveTarget, folder_id: moveFolderId })}
              disabled={!access.edit || moveMutation.isPending}
            >
              {moveMutation.isPending ? t("Spostamento...") : t("Sposta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

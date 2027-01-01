import { marketingTemplateCommand } from "@/lib/email-ai/marketingAuthorization";
import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { useState } from "react";
import { useDebounce } from "@/hooks/useDebounce";
import { useEmailTemplatesPaginated } from "@/hooks/useEmailCampaignsPaginated";
import { useAuth } from "@/contexts/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent,
  DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText, Folder,
  FolderInput,
  FolderPlus, MoreHorizontal, Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { TemplateDialog } from "./TemplateDialog";
import { CreateFolderDialog } from "./CreateFolderDialog";
import { toast } from "sonner";
import { format } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function EmailTemplatesTab({ inSecondoPiano = false }: {
  /** C'è già un'azione più importante nella pagina: «Nuovo modello» diventa un bottone chiaro. */
  inSecondoPiano?: boolean;
}) {
  const tr = useT();
  const access = useMarketingEmailAccess();
  const { effectiveCompany: company } = useAuth();
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTemplate, setEditTemplate] = useState<any>(null);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput, 350);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<Array<{ id: string | null; name: string }>>([
    { id: null, name: "Home" },
  ]);
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(10);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // Move to folder
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [moveFolderId, setMoveFolderId] = useState<string | null>(null);

  // La pagina torna alla prima dove cambiano ricerca e cartella, non in un effetto.

  const { data: templateData, isLoading, isError, refetch } = useEmailTemplatesPaginated(
    company?.id,
    { search, folderId: currentFolderId },
    { page, perPage }
  );

  const templates = templateData?.data ?? [];
  const totalCount = templateData?.total ?? 0;

  const { data: folders = [] } = useQuery({
    queryKey: ["email-folders", company?.id, "template", access.key],
    enabled: !!company?.id && access.list,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_folders")
        .select("*")
        .eq("company_id", company!.id)
        .eq("folder_type", "template");
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const createFolderMut = useMutation({
    mutationFn: async (name: string) => {
      if (!access.edit) throw new Error("Accesso negato");
      const { error } = await supabase.from("email_folders").insert({
        company_id: company!.id,
        name,
        folder_type: "template",
        parent_id: currentFolderId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(tr("Cartella creata"));
      qc.invalidateQueries({ queryKey: ["email-folders"] });
      setFolderDialogOpen(false);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!company?.id) throw new Error("Azienda non disponibile");
      if (!access.edit) throw new Error("Accesso negato");
      await marketingTemplateCommand(company!.id,"delete", id);
    },
    onSuccess: () => {
      toast.success(tr("Template eliminato"));
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      setDeleteTarget(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (template: any) => {
      if (!company?.id) throw new Error("Azienda non disponibile");
      if (!access.edit) throw new Error("Accesso negato");
      await marketingTemplateCommand(company!.id,"create",null,{
        name: `Copia di ${template.name}`,
        subject: template.subject,
        html_content: template.html_content,
        json_content: template.json_content,
        type: template.type,folder_id: template.folder_id
      });
    },
    onSuccess: () => {
      toast.success(tr("Template duplicato"));
      qc.invalidateQueries({ queryKey: ["email-templates"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const moveMutation = useMutation({
    mutationFn: async ({ id, folder_id }: { id: string; folder_id: string | null }) => {
      if (!company?.id) throw new Error("Azienda non disponibile");
      if (!access.edit) throw new Error("Accesso negato");
      await marketingTemplateCommand(company!.id,"update",id,{ folder_id });
    },
    onSuccess: () => {
      toast.success(tr("Template spostato"));
      qc.invalidateQueries({ queryKey: ["email-templates"] });
      setMoveTarget(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const currentFolders = folders.filter((f: any) => f.parent_id === currentFolderId);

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

  const cercando = !!search.trim();
  const dentroCartella = folderPath.length > 1;
  const nuovoModello = () => { setEditTemplate(null); setDialogOpen(true); };

  if (access.loading) return <p>{tr("Caricamento...")}</p>;
  if (!access.list) return <p>{tr("Accesso negato")}</p>;

  return (
    <div className="space-y-4">
      {/* Una riga sola, come in Campagne: la scheda dice già «Modelli». */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder={tr("Cerca in tutte le cartelle…")} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); setPage(0); }} />
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm"
            disabled={!access.edit}
            onClick={() => setFolderDialogOpen(true)}>
            <FolderPlus className="mr-1 h-4 w-4" />{" "}
            <span className="hidden sm:inline">{tr("Crea cartella")}</span>
          </Button>
          <Button size="sm" variant={inSecondoPiano ? "outline" : "default"} disabled={!access.edit} onClick={nuovoModello}>
            <Plus className="mr-1 h-4 w-4" /> {tr("Nuovo modello")}
          </Button>
        </div>
      </div>

      {/* Il percorso serve solo dentro una cartella. */}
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
      {currentFolders.length > 0 && !cercando && (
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
        <div role="alert" className="p-6 text-center"><Button variant="outline" onClick={() => refetch()}>{tr("Riprova")}</Button></div>
      ) : isLoading ? (
        <div className="py-12 text-center text-muted-foreground">{tr("Caricamento...")}</div>
      ) : templates.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <FileText aria-hidden="true" className="eic-icona-vuoto" />
            {cercando ? (
              <>
                <p className="font-medium text-foreground">{tr("Nessun modello con questa ricerca")}</p>
                <Button variant="outline" size="sm" onClick={() => { setSearchInput(""); setPage(0); }}>{tr("Mostra tutti")}</Button>
              </>
            ) : dentroCartella ? (
              <p className="font-medium text-foreground">{tr("Questa cartella è vuota")}</p>
            ) : (
              <>
                <p className="text-lg font-bold text-[color:var(--blu)]">{tr("Ancora nessun modello")}</p>
                <p className="max-w-md text-sm text-muted-foreground">
                  {tr("Un modello è un'email pronta da riusare: la scrivi una volta e la usi per tutte le campagne.")}
                </p>
                <Button size="sm" variant="outline"
                      disabled={!access.edit}
                      onClick={nuovoModello}>
                  <Plus className="mr-1 h-4 w-4" />{" "}
                      {tr("Crea il primo modello")}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <Table wrapperClassName="rounded-xl border bg-card">
            <TableHeader>
              <TableRow>
                <TableHead>{tr("Titolo")}</TableHead>
                <TableHead>{tr("Oggetto")}</TableHead>
                <TableHead>{tr("Aggiornato il")}</TableHead>
                <TableHead className="md:max-lg:hidden">{tr("Cartella")}</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((t: any) => (
                // Tutti i modelli hanno tipo «html»: la colonna diceva «html»
                // su ogni riga. L'oggetto invece aiuta a riconoscerli.
                <TableRow key={t.id} className="cursor-pointer" onClick={() => { setEditTemplate(t); setDialogOpen(true); }}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell className="max-w-xs truncate text-muted-foreground">{t.subject || "—"}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {format(new Date(t.updated_at), "dd MMM yyyy", { locale: dateFnsCampo() })}
                  </TableCell>
                  <TableCell className="text-muted-foreground md:max-lg:hidden">
                    {t.folder_id ? (folders.find((f: any) => f.id === t.folder_id)?.name || "—") : "—"}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button aria-label={tr("Altre azioni")} size="icon" variant="ghost"><MoreHorizontal className="h-4 w-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            disabled={!access.edit}
                            onClick={() => { setEditTemplate(t); setDialogOpen(true); }}>
                          <Pencil className="h-4 w-4 mr-2" /> {tr("Modifica")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!access.edit}
                            onClick={() => duplicateMutation.mutate(t)}>
                          <Copy className="h-4 w-4 mr-2" /> {tr("Duplica")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!access.edit}
                            onClick={() => { setMoveTarget(t.id); setMoveFolderId(t.folder_id || null); }}>
                          <FolderInput className="h-4 w-4 mr-2" /> {" "}
                            {tr("Sposta in cartella")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            disabled={!access.edit}
                            className="text-destructive" onClick={() => setDeleteTarget(t.id)}>
                          <Trash2 className="h-4 w-4 mr-2" /> {tr("Elimina")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {/* Pagination: con dieci modelli o meno è solo rumore. */}
          {totalCount > 10 && (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>{showing}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" /> {tr("Precedente")}
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
                  {tr("Successivo")} <ChevronRight className="h-4 w-4" />
                </Button>
                <Select value={String(perPage)} onValueChange={(v) => { setPerPage(Number(v)); setPage(0); }}>
                  <SelectTrigger className="h-8 w-[100px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">{tr("10 / pagina")}</SelectItem>
                    <SelectItem value="25">{tr("25 / pagina")}</SelectItem>
                    <SelectItem value="50">{tr("50 / pagina")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </>
      )}

      <TemplateDialog open={dialogOpen} onOpenChange={setDialogOpen} template={editTemplate} defaultFolderId={currentFolderId} />
      <CreateFolderDialog
        open={folderDialogOpen}
        onOpenChange={setFolderDialogOpen}
        onConfirm={(name) => createFolderMut.mutate(name)}
        isPending={createFolderMut.isPending}
      />

      {/* Delete dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Elimina template")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Sei sicuro di voler eliminare questo template? L'azione non può essere annullata.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? tr("Eliminazione...") : tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Move to folder dialog */}
      <Dialog open={!!moveTarget} onOpenChange={(open) => !open && setMoveTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("Sposta in cartella")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{tr("Cartella di destinazione")}</Label>
            <Select value={moveFolderId || "__home__"} onValueChange={(v) => setMoveFolderId(v === "__home__" ? null : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__home__">{tr("Home (nessuna cartella)")}</SelectItem>
                {folders.map((f: any) => (
                  <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveTarget(null)}>{tr("Annulla")}</Button>
            <Button
              onClick={() => moveTarget && moveMutation.mutate({ id: moveTarget, folder_id: moveFolderId })}
              disabled={moveMutation.isPending}
            >
              {moveMutation.isPending ? tr("Spostamento...") : tr("Sposta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

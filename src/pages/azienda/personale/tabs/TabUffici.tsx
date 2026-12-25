/**
 * Personale → Uffici.
 *
 * Gli uffici dell'azienda (Amministrazione, Tecnico, Commerciale, Cantiere…),
 * con i loro membri e un responsabile. Servono al flusso di lavoro commessa:
 * un passo può andare a una persona o a un ufficio, e assegnare all'ufficio è
 * ciò che tiene in piedi il flusso quando le persone cambiano.
 */

import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useUffici, useSalvaUfficio, useEliminaUfficio, type Ufficio } from "@/hooks/useUffici";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Building2, MoreHorizontal, Plus } from "lucide-react";
import { FuoriDagliUffici } from "@/components/personale/FuoriDagliUffici";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NESSUN_RESPONSABILE = "__nessuno__";

const COLONNE = "md:grid md:grid-cols-[minmax(0,1.2fr)_11rem_minmax(0,1.6fr)_2.25rem]";

/** Suggerimenti al primo avvio: sono i reparti che ricorrono in ogni impresa. */
const UFFICI_TIPICI = ["Amministrazione", "Ufficio tecnico", "Commerciale", "Cantiere", "Acquisti"];

export function TabUffici() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  const { data: uffici = [], isLoading, isError, isFetching, refetch } = useUffici(companyId);
  const staffQuery = useCompanyStaffUsers(companyId);
  const staff = useMemo(() => staffQuery.data || [], [staffQuery.data]);
  const permissions = usePermissions();
  const canEdit = !permissions.isLoading && !permissions.solaLettura && permissions.isAdmin;
  const salva = useSalvaUfficio(companyId);
  const elimina = useEliminaUfficio(companyId);

  const [inModifica, setInModifica] = useState<Ufficio | null>(null);
  const [nuovoAperto, setNuovoAperto] = useState(false);
  const [daEliminare, setDaEliminare] = useState<Ufficio | null>(null);
  const [fuoriAperto, setFuoriAperto] = useState(false);

  const nomePersona = useMemo(() => {
    const m = new Map<string, string>();
    staff.forEach((p) => m.set(p.id, `${p.first_name || ""} ${p.last_name || ""}`.trim() || t("Utente")));
    return m;
  }, [staff, t]);

  const personeInUnUfficio = useMemo(
    () => new Set(uffici.flatMap((u) => u.membri)),
    [uffici],
  );
  const senzaUfficio = staff.filter((p) => !personeInUnUfficio.has(p.id)).map((p) => ({ id: p.id, nome: nomePersona.get(p.id) ?? t("Utente") }));
  const puoCambiare = canEdit && !staffQuery.isLoading && !staffQuery.isError;

  return (
    <div className="space-y-3">
      {staffQuery.isError && <HrQueryError label={t("Membri aziendali non disponibili")} onRetry={staffQuery.refetch} />}
      <ComandiPagina nuovo={canEdit ? { etichetta: t("Nuovo ufficio"), breve: t("Nuovo"), onClick: () => setNuovoAperto(true), disabled: !puoCambiare } : undefined} />
      <OperationalSummary compatto fascia label={t("Uffici")} title={t("Riepilogo")} icon={Building2}
        note={t("Un passo del flusso commessa può essere assegnato a un ufficio invece che a una persona.")}>
        <OperationalSummaryMetric tone="blue" label={t("Uffici")} value={uffici.length} isLoading={isLoading} />
        {uffici.length > 0 && senzaUfficio.length > 0 && (
          <OperationalSummaryMetric tone="orange" label={t("Fuori da ogni ufficio")} value={senzaUfficio.length} onClick={() => setFuoriAperto(true)} />
        )}
      </OperationalSummary>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">{t("Caricamento…")}</div>
      ) : isError ? <HrQueryError label={t("Uffici non disponibili")} onRetry={refetch} /> : uffici.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("Nessun ufficio. Finché non ce n'è uno, i passi del flusso si possono assegnare solo a singole persone.")}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {UFFICI_TIPICI.map((nome) => (
                <Button
                  key={nome}
                  variant="outline"
                  size="sm"
                  disabled={!canEdit || salva.isPending}
                  onClick={() => salva.mutate({ nome, membri: [] })}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> {t(nome)}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className={cn(COLONNE, "hidden items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground")}>
            <span>{t("Ufficio")}</span><span>{t("Responsabile")}</span><span>{t("Membri")}</span><span />
          </div>
          <ul className="divide-y">
            {uffici.map((u) => {
              const nomi = u.membri.map((id) => nomePersona.get(id) ?? t("Utente"));
              return (
                <li key={u.id} className={cn(COLONNE, "flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm", !u.attivo && "text-muted-foreground")}>
                  <div className="min-w-0 flex-1 basis-3/4">
                    <button type="button" className="max-w-full truncate text-left font-medium enabled:hover:underline" disabled={!puoCambiare} onClick={() => setInModifica(u)}>{u.nome}</button>
                    {(u.descrizione || !u.attivo) && (
                      <p className="truncate text-xs text-muted-foreground" title={u.descrizione ?? undefined}>{[!u.attivo && t("Disattivato"), u.descrizione].filter(Boolean).join(" · ")}</p>
                    )}
                  </div>
                  <span className="truncate max-md:order-2 max-md:basis-full max-md:text-xs">
                    {u.responsabile_id ? nomePersona.get(u.responsabile_id) ?? "—" : <span className="text-muted-foreground">{t("nessuno")}</span>}
                  </span>
                  {/* Un ufficio vuoto non è un dettaglio: le attività che gli arrivano non le vedrebbe nessuno. */}
                  {nomi.length === 0
                    ? <span className="text-orange-700 dark:text-orange-300 max-md:order-3 max-md:basis-full max-md:text-xs" title={t("Nessun membro: le attività assegnate qui non le vedrebbe nessuno.")}>{t("Nessuno: le attività non le vede nessuno")}</span>
                    : <span className="line-clamp-2 max-md:order-3 max-md:basis-full max-md:text-xs" title={nomi.join(", ")}>{nomi.join(", ")}</span>}
                  {canEdit ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8 max-md:order-1" aria-label={t("Altro su «{title}»", { title: u.nome })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={!puoCambiare} onSelect={() => setInModifica(u)}>{t("Modifica")}</DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDaEliminare(u)}>{t("Elimina")}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : <span />}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {fuoriAperto && senzaUfficio.length > 0 && (
        <FuoriDagliUffici
          persone={senzaUfficio}
          uffici={uffici.filter((u) => u.attivo)}
          puoModificare={puoCambiare}
          inCorso={salva.isPending || isFetching}
          onAggiungi={(ufficioId, persone) => {
            const u = uffici.find((x) => x.id === ufficioId);
            if (u) salva.mutate({ ...u, membri: [...u.membri, ...persone] }, { onSuccess: () => setFuoriAperto(false) });
          }}
          onClose={() => setFuoriAperto(false)}
        />
      )}

      {(nuovoAperto || inModifica) && (
        <UfficioDialog
          key={inModifica?.id ?? "nuovo"}
          ufficio={inModifica}
          staff={staff.map((p) => ({ id: p.id, nome: nomePersona.get(p.id) ?? t("Utente") }))}
          salvataggioInCorso={salva.isPending}
          onSalva={(dati) => salva.mutate(dati, {
            onSuccess: () => { setInModifica(null); setNuovoAperto(false); },
          })}
          onClose={() => { setInModifica(null); setNuovoAperto(false); }}
        />
      )}

      <AlertDialog open={!!daEliminare} onOpenChange={(o) => !o && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{nome}»?", { nome: String(daEliminare?.nome ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("I passi del flusso e le attività assegnate a questo ufficio non si perdono: restano semplicemente senza ufficio, da riassegnare.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canEdit || elimina.isPending}
              onClick={(event) => { event.preventDefault(); if (daEliminare) elimina.mutate(daEliminare.id, { onSuccess: () => setDaEliminare(null) }); }}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface UfficioDialogProps {
  ufficio: Ufficio | null;
  staff: Array<{ id: string; nome: string }>;
  salvataggioInCorso: boolean;
  onSalva: (dati: {
    id?: string; nome: string; descrizione: string | null;
    responsabile_id: string | null; attivo: boolean; membri: string[];
  }) => void;
  onClose: () => void;
}

function UfficioDialog({ ufficio, staff, salvataggioInCorso, onSalva, onClose }: UfficioDialogProps) {
  const t = useT();
  const [nome, setNome] = useState(ufficio?.nome ?? "");
  const [descrizione, setDescrizione] = useState(ufficio?.descrizione ?? "");
  const [responsabile, setResponsabile] = useState<string>(ufficio?.responsabile_id ?? NESSUN_RESPONSABILE);
  const [attivo, setAttivo] = useState(ufficio?.attivo ?? true);
  const [membri, setMembri] = useState<string[]>(ufficio?.membri ?? []);

  const togglMembro = (id: string) =>
    setMembri((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const salva = () => {
    onSalva({
      id: ufficio?.id,
      nome,
      descrizione: descrizione.trim() || null,
      responsabile_id: responsabile === NESSUN_RESPONSABILE ? null : responsabile,
      attivo,
      membri,
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ufficio ? t("Modifica ufficio") : t("Nuovo ufficio")}</DialogTitle>
          <DialogDescription>
            {t("Le attività assegnate a questo ufficio le vedono tutti i membri; il responsabile se le trova in carico, ma chiunque del gruppo può prenderle.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{t("Nome")}</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Es. Amministrazione")} maxLength={60} />
          </div>

          <div className="space-y-1.5">
            <Label>{t("Descrizione")} <span className="text-muted-foreground font-normal">{t("(facoltativa)")}</span></Label>
            <Input value={descrizione} onChange={(e) => setDescrizione(e.target.value)} placeholder={t("Di cosa si occupa")} maxLength={160} />
          </div>

          <div className="space-y-1.5">
            <Label>{t("Responsabile")}</Label>
            <Select value={responsabile} onValueChange={setResponsabile}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NESSUN_RESPONSABILE}>{t("Nessuno — resta da prendere in carico")}</SelectItem>
                {staff.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {t("Il responsabile entra automaticamente fra i membri.")}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>{t("Membri")}</Label>
            <div className="rounded-md border divide-y max-h-60 overflow-y-auto">
              {staff.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">{t("Nessun utente nello staff.")}</p>
              ) : staff.map((p) => (
                <label key={p.id} className="flex items-center gap-2 p-2 text-sm cursor-pointer hover:bg-muted/50">
                  <Checkbox
                    checked={membri.includes(p.id) || p.id === responsabile}
                    disabled={p.id === responsabile}
                    onCheckedChange={() => togglMembro(p.id)}
                  />
                  <span>{p.nome}</span>
                  {p.id === responsabile && (
                    <span className="ml-auto text-xs text-muted-foreground">{t("responsabile")}</span>
                  )}
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">{t("Ufficio attivo")}</p>
              <p className="text-xs text-muted-foreground">{t("Se lo spegni non viene più proposto nei flussi.")}</p>
            </div>
            <Switch checked={attivo} onCheckedChange={setAttivo} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
          <Button onClick={salva} disabled={salvataggioInCorso || !nome.trim()}>
            {salvataggioInCorso ? t("Salvataggio…") : t("Salva ufficio")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

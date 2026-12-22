/**
 * FeriePersonali — ferie, permessi e ROL per dipendente ufficio (company_staff)
 * Riusa useMyHrProfilo e useCreateRichiesta dagli hook HR esistenti
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, differenceInCalendarDays, parseISO } from "date-fns";
import {
  Palmtree, Plus, Clock, RotateCcw, CheckCircle2,
  XCircle, Loader2, UserX, Ban, ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useMyHrProfilo } from "@/hooks/useTimbratura";
import { annullaRichiestaPersonale, useCreateRichiesta } from "@/hooks/useRichieste";
import { allegaDocumento, useRegoleRichieste } from "@/hooks/useRichiesteEstese";
import { RispondiProposta } from "@/components/personale/richieste/AltreDate";
import { DocumentoRichiesta, SceltaDocumento } from "@/components/personale/richieste/DocumentoRichiesta";
import { RichiesteDaDecidere } from "@/components/personale/richieste/RichiesteDaDecidere";
import { useAuth } from "@/contexts/AuthContext";
import type { HrRichiesta, RichiestaTipo, RichiestaStato } from "@/types/hr";
import { chiedeDocumento, GRUPPI_TIPO_RICHIESTA, NOME_TIPO_RICHIESTA, nomeTipoRichiesta, oreAmmesse } from "@/lib/personale/tipiRichiesta";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { apreDatiPersonali } from "@/lib/personale/ruoliPersonali";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ── Configurazione badge stato ─────────────────────────────────────────────
const STATO_CONFIG: Record<RichiestaStato, { label: string; icon: React.ElementType; className: string }> = {
  in_attesa:  { label: "In attesa",  icon: Clock,        className: "bg-amber-50  text-amber-800  border-amber-200"  },
  approvata:  { label: "Approvata",  icon: CheckCircle2, className: "bg-green-50  text-green-800  border-green-200"  },
  rifiutata:  { label: "Rifiutata",  icon: XCircle,      className: "bg-red-50    text-red-800    border-red-200"    },
  annullata:  { label: "Annullata",  icon: Ban,          className: "bg-slate-50  text-slate-600  border-slate-200"  },
  revocata:   { label: "Revocata",   icon: RotateCcw,    className: "bg-slate-50  text-slate-600  border-slate-200"  },
};

// ── Tipi richiesta ─────────────────────────────────────────────────────────
// Le note e le correzioni di timbratura si mandano dalla pagina delle timbrature.
const GRUPPI = GRUPPI_TIPO_RICHIESTA.map(g => ({ ...g, tipi: g.tipi.filter(x => x !== "rettifica_timbratura" && x !== "segnalazione") }));

// ── Form data ──────────────────────────────────────────────────────────────
interface NuovaRichiestaForm {
  tipo: RichiestaTipo;
  data_inizio: string;
  data_fine: string;
  ore_richieste: string;
  motivo: string;
}

const FORM_DEFAULT: NuovaRichiestaForm = {
  tipo: "ferie",
  data_inizio: format(new Date(), "yyyy-MM-dd"),
  data_fine: format(new Date(), "yyyy-MM-dd"),
  ore_richieste: "",
  motivo: "",
};

// ─────────────────────────────────────────────────────────────────────────────
export default function FeriePersonali() {
  const tr = useT();
  const { role } = useAuth();
  const { data: profilo, isLoading: loadingProfilo } = useMyHrProfilo();
  const createMutation = useCreateRichiesta();
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<NuovaRichiestaForm>(FORM_DEFAULT);
  const [documento, setDocumento] = useState<File | null>(null);
  const { disponibile } = useRegoleRichieste(profilo?.company_id);
  const [annullandoId, setAnnullandoId] = useState<string | null>(null);

  // Richieste personali
  const { data: mieRichieste = [], isLoading: loadingRichieste } = useQuery({
    queryKey: ["my-richieste", profilo?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_richieste")
        .select("*")
        .eq("profilo_id", profilo!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as HrRichiesta[];
    },
    enabled: !!profilo?.id,
    staleTime: 2 * 60 * 1000,
  });

  // ── Guard ruolo: chi lavora in ufficio, venditori e call center ───────────────────
  if (role && !apreDatiPersonali(role)) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center px-4">
        <ShieldAlert className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold">{tr("Accesso non autorizzato")}</h3>
        <p className="text-muted-foreground mt-2">
          {tr("Questa sezione non è disponibile per il tuo ruolo.")}
        </p>
      </div>
    );
  }

  // ── Loading ───────────────────────────────────────────────────────────
  if (loadingProfilo) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  // ── Nessun profilo HR ──────────────────────────────────────────────────
  if (!profilo) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center px-4">
        <UserX className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold">{tr("Profilo HR non configurato")}</h3>
        <p className="text-muted-foreground mt-2 max-w-sm">
          {tr("Il tuo profilo HR non è ancora stato configurato.")}{" "}
          {tr("Contatta l'amministratore per completare la configurazione.")}
        </p>
      </div>
    );
  }

  // ── Submit nuova richiesta ────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!form.data_inizio || !form.data_fine) {
      toast.error(tr("Inserisci le date della richiesta"));
      return;
    }
    if (form.data_fine < form.data_inizio) {
      toast.error(tr("La data di fine non può precedere la data di inizio"));
      return;
    }
    try {
      const { id } = await createMutation.mutateAsync({
        profilo_id: profilo.id,
        tipo: form.tipo,
        data_inizio: form.data_inizio,
        data_fine: form.data_fine,
        ore_richieste: form.ore_richieste && oreAmmesse(form.tipo, form.data_inizio, form.data_fine) ? Number(form.ore_richieste) : null,
        motivo: form.motivo || null,
      });
      if (documento && disponibile && chiedeDocumento(form.tipo)) {
        // La richiesta è già partita: se il file non passa si aggiunge dall'elenco.
        await allegaDocumento({ id, company_id: profilo.company_id, profilo_id: profilo.id }, documento)
          .catch((e) => toast.warning(tr("Richiesta inviata, ma il documento no: aggiungilo dall'elenco."), { description: tr(messaggioErrore(e, "")) || undefined }));
      }
      setDialogOpen(false);
      setForm(FORM_DEFAULT);
      setDocumento(null);
      qc.invalidateQueries({ queryKey: ["my-richieste"] });
    } catch {
      // L'errore (saldo insufficiente / sovrapposizione) è già mostrato dal
      // toast onError della mutation: teniamo aperto il dialog senza chiuderlo
      // né resettare il form, e senza rejection non gestita.
    }
  };

  // ── Annulla richiesta ─────────────────────────────────────────────────
  const handleAnnulla = async (id: string) => {
    if (!profilo?.id) return;
    setAnnullandoId(id);
    try {
      const annullata = await annullaRichiestaPersonale(id, profilo.id, profilo.company_id);
      if (annullata) toast.success(tr("Richiesta annullata"));
      else toast.info(tr("La richiesta è già stata aggiornata. Controlla il nuovo stato."));
    } catch (errore) {
      toast.error(tr("Impossibile annullare la richiesta"), {
        description: messaggioErrore(errore, tr("Riprova tra poco.")),
      });
    } finally {
      await qc.invalidateQueries({ queryKey: ["my-richieste", profilo.id] });
      setAnnullandoId(null);
    }
  };

  // ── Saldo ferie ────────────────────────────────────────────────────────
  const feriePerc = profilo.ferie_anno_giorni > 0
    ? Math.min(100, ((profilo.ferie_residue ?? 0) / profilo.ferie_anno_giorni) * 100)
    : 0;
  const permPerc = profilo.permessi_anno_ore > 0
    ? Math.min(100, ((profilo.permessi_residui_ore ?? 0) / profilo.permessi_anno_ore) * 100)
    : 0;
  const rolPerc = profilo.rol_anno_ore > 0
    ? Math.min(100, ((profilo.rol_residuo_ore ?? 0) / profilo.rol_anno_ore) * 100)
    : 0;

  return (
    <div className="space-y-4">
      {/* Header compatto */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Palmtree className="h-[18px] w-[18px] text-primary" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold leading-tight">{tr("Ferie & Permessi")}</h1>
            <p className="text-xs text-muted-foreground">{tr("Gestisci le tue richieste")}</p>
          </div>
        </div>
        <Button size="sm" className="shrink-0" onClick={() => { setForm(FORM_DEFAULT); setDialogOpen(true); }}>
          <Plus className="h-4 w-4 mr-1.5" />
          {tr("Nuova")}
        </Button>
      </div>

      {/* BLOCCO A — Saldo ferie (3 card affiancate anche su mobile) */}
      <div className="grid grid-cols-3 gap-2">
        {/* Ferie */}
        <Card>
          <CardContent className="p-3">
            <div className="flex items-start justify-between mb-2">
              <div>
                <p className="text-[10px] font-medium text-muted-foreground uppercase">{tr("Ferie")}</p>
                <p className="text-xl font-bold mt-0.5">{profilo.ferie_residue ?? 0}</p>
                <p className="text-xs text-muted-foreground">
                  {tr("giorni su {n}", { n: profilo.ferie_anno_giorni })}
                </p>
              </div>
              <Palmtree className="h-5 w-5 text-green-500 mt-1" />
            </div>
            <Progress value={feriePerc} className="h-1.5" />
          </CardContent>
        </Card>
        {/* Permessi */}
        <Card>
          <CardContent className="p-3">
            <div className="flex items-start justify-between mb-2">
              <div>
                <p className="text-[10px] font-medium text-muted-foreground uppercase">{tr("Permessi")}</p>
                <p className="text-xl font-bold mt-0.5">{profilo.permessi_residui_ore ?? 0}</p>
                <p className="text-xs text-muted-foreground">
                  {tr("ore su {n}", { n: profilo.permessi_anno_ore })}
                </p>
              </div>
              <Clock className="h-5 w-5 text-blue-500 mt-1" />
            </div>
            <Progress value={permPerc} className="h-1.5" />
          </CardContent>
        </Card>
        {/* ROL */}
        <Card>
          <CardContent className="p-3">
            <div className="flex items-start justify-between mb-2">
              <div>
                <p className="text-[10px] font-medium text-muted-foreground uppercase">ROL</p>
                <p className="text-xl font-bold mt-0.5">{profilo.rol_residuo_ore ?? 0}</p>
                <p className="text-xs text-muted-foreground">
                  {tr("ore su {n}", { n: profilo.rol_anno_ore })}
                </p>
              </div>
              <RotateCcw className="h-5 w-5 text-purple-500 mt-1" />
            </div>
            <Progress value={rolPerc} className="h-1.5" />
          </CardContent>
        </Card>
      </div>

      <RichiesteDaDecidere companyId={profilo.company_id} />

      {/* BLOCCO B — Le mie richieste */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{tr("Le mie richieste")}</CardTitle>
        </CardHeader>
        <CardContent>
          {loadingRichieste ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
            </div>
          ) : mieRichieste.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Palmtree className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">{tr("Nessuna richiesta ancora inviata")}</p>
              <Button
                variant="link"
                className="mt-1 text-sm"
                onClick={() => { setForm(FORM_DEFAULT); setDialogOpen(true); }}
              >
                {tr("Crea la prima richiesta →")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {mieRichieste.map(r => {
                const cfg = STATO_CONFIG[r.stato as RichiestaStato] ?? STATO_CONFIG.in_attesa;
                const StatusIcon = cfg.icon;
                const tipoLabel = nomeTipoRichiesta(r.tipo);
                const giorni = r.data_fine
                  ? differenceInCalendarDays(parseISO(r.data_fine), parseISO(r.data_inizio)) + 1
                  : 1;

                return (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-start justify-between rounded-lg border p-3 gap-3"
                  >
                    <div className="flex flex-1 items-start gap-3 min-w-0">
                      <StatusIcon className={cn("h-4 w-4 mt-0.5 shrink-0", cfg.className.includes("green") ? "text-green-600" : cfg.className.includes("amber") ? "text-amber-600" : cfg.className.includes("red") ? "text-red-600" : "text-slate-400")} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">{tr(tipoLabel)}</span>
                          <Badge variant="outline" className={cn("text-xs", cfg.className)}>
                            {tr(cfg.label)}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {format(parseISO(r.data_inizio), "d MMM yyyy", { locale: dateFnsCampo() })}
                          {r.data_fine && r.data_fine !== r.data_inizio &&
                            ` → ${format(parseISO(r.data_fine), "d MMM yyyy", { locale: dateFnsCampo() })}`}
                          {" · "}
                          {r.ore_richieste ? `${r.ore_richieste}h` : tr(giorni === 1 ? "{n} giorno" : "{n} giorni", { n: giorni })}
                        </p>
                        {r.note_risposta && (
                          <p className={cn("mt-1 text-xs", r.stato === "rifiutata" ? "text-red-700" : "text-muted-foreground")}>
                            {tr("Risposta:")} <span dir="auto">{r.note_risposta}</span>
                          </p>
                        )}
                        {disponibile && <DocumentoRichiesta richiesta={r} />}
                      </div>
                    </div>
                    {r.stato === "in_attesa" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs text-muted-foreground hover:text-red-600 shrink-0"
                        disabled={annullandoId === r.id}
                        onClick={() => handleAnnulla(r.id)}
                      >
                        {annullandoId === r.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          tr("Annulla")
                        )}
                      </Button>
                    )}
                    {disponibile && <RispondiProposta richiesta={r} />}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* BLOCCO C — Dialog nuova richiesta */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Nuova richiesta")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="tipo">{tr("Tipo")}</Label>
              <Select
                value={form.tipo}
                onValueChange={v => setForm(f => ({ ...f, tipo: v as RichiestaTipo }))}
              >
                <SelectTrigger id="tipo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GRUPPI.map(g => (
                    <SelectGroup key={g.titolo}>
                      <SelectLabel>{tr(g.titolo)}</SelectLabel>
                      {g.tipi.map(x => <SelectItem key={x} value={x}>{tr(NOME_TIPO_RICHIESTA[x])}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="data_inizio">{tr("Dal")}</Label>
                <Input
                  id="data_inizio"
                  type="date"
                  value={form.data_inizio}
                  onChange={e => { const v = e.target.value; setForm(f => ({ ...f, data_inizio: v, data_fine: f.data_fine < v || f.data_fine === f.data_inizio ? v : f.data_fine })); }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="data_fine">{tr("Al")}</Label>
                <Input
                  id="data_fine"
                  type="date"
                  value={form.data_fine}
                  min={form.data_inizio}
                  onChange={e => setForm(f => ({ ...f, data_fine: e.target.value }))}
                />
              </div>
            </div>

            {oreAmmesse(form.tipo, form.data_inizio, form.data_fine) && (
              <div className="space-y-1.5">
                <Label htmlFor="ore">{tr("Ore (vuoto = tutto il giorno)")}</Label>
                <Input
                  id="ore"
                  type="number"
                  min="0.5"
                  max="24"
                  step="0.5"
                  placeholder={tr("es. 4")}
                  value={form.ore_richieste}
                  onChange={e => setForm(f => ({ ...f, ore_richieste: e.target.value }))}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="motivo">{tr("Motivo (facoltativo)")}</Label>
              <Textarea
                id="motivo"
                rows={3}
                placeholder={tr("Note aggiuntive...")}
                value={form.motivo}
                onChange={e => setForm(f => ({ ...f, motivo: e.target.value }))}
              />
            </div>
            {disponibile && chiedeDocumento(form.tipo) && <SceltaDocumento file={documento} onFile={setDocumento} />}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {tr("Annulla")}
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tr("Invia richiesta")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

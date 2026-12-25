import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * HrAssenzeSection — tutte le assenze del dipendente in un elenco solo.
 * Malattie, infortuni e congedi si registrano qui (dal–al, giorni, protocollo
 * INPS, certificato); ferie e permessi arrivano dalle Richieste, in sola lettura.
 */
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  useHrAssenze, useRichiesteAssenzaPersona, useUpsertHrAssenza, useDeleteHrAssenza,
} from "@/hooks/useHrAssenze";
import { usePermissions } from "@/hooks/usePermissions";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { Badge } from "@/components/ui/badge";
import { giorniDelPeriodo, giorniScrittiAMano, unisciAssenze, type TipoRichiestaAssenza } from "@/lib/personale/assenzeUnite";
import type { RichiestaStato } from "@/types/hr";
import { uploadHrFile, getHrFileUrl } from "@/hooks/useHrDocumenti";
import type { HrAssenza } from "@/types/hrDocumenti";
import { TIPO_ASSENZA, tipoAssenzaLabel } from "@/types/hrDocumenti";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { HeartPulse, Plus, Download, Pencil, Trash2, Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { apriDocumentoDopoAttesa } from "@/lib/campo/apriDocumento";

function fmt(d: string | null): string {
  if (!d) return "—";
  const [y, m, g] = d.split("-");
  return `${g}/${m}/${y}`;
}

interface Props { profiloId: string; companyId: string; userId?: string | null; }
/** Ferie, permessi e ROL scalano il saldo solo passando dalle Richieste: qui si correggono le voci vecchie, non se ne fanno. */
const DA_RICHIESTE = new Set<string>(["ferie", "permesso", "rol"]);
const EMPTY: Partial<HrAssenza> = { tipo: "malattia" };
const AZIONE = "h-8 w-8 max-sm:h-11 max-sm:w-11";
const CLASSE_STATO: Record<RichiestaStato, string> = {
  in_attesa: "bg-orange-100 text-orange-700 border-orange-200",
  approvata: "bg-emerald-100 text-emerald-700 border-emerald-200",
  rifiutata: "bg-red-100 text-red-700 border-red-200",
  annullata: "bg-muted text-muted-foreground border-transparent",
  revocata: "bg-muted text-muted-foreground border-transparent",
};

export function HrAssenzeSection({ profiloId, companyId, userId }: Props) {
  const tr = useT();
  const eventi = useHrAssenze(profiloId);
  const richieste = useRichiesteAssenzaPersona(companyId, profiloId, userId);
  const upsert = useUpsertHrAssenza(profiloId);
  const del = useDeleteHrAssenza(profiloId);
  const permissions = usePermissions();
  const canEdit = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditPersone);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<HrAssenza>>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const inCorso = useRef(false);
  const aMano = useRef(false);
  // Se il salvataggio fallisce dopo il caricamento, riprovando non si carica due volte lo stesso file.
  const caricato = useRef<{ file: File; path: string; name: string } | null>(null);

  const voci = unisciAssenze(eventi.data ?? [], richieste.data ?? []);
  const inCaricamento = eventi.isPending || richieste.isPending;
  const conErrore = eventi.isError || richieste.isError;
  const saving = busy || upsert.isPending;

  const nomiRichieste: Record<TipoRichiestaAssenza, string> = {
    ferie: tr("Ferie"), permesso: tr("Permesso"), rol: tr("ROL"), malattia: tr("Malattia"),
    infortunio: tr("Infortunio"), maternita: tr("Maternità"), paternita: tr("Paternità"), lutto: tr("Lutto"),
    legge_104: tr("Legge 104"), sciopero: tr("Sciopero"), congedo_studio: tr("Congedo studio"),
  };
  const nomiStati: Record<RichiestaStato, string> = {
    in_attesa: tr("In attesa"), approvata: tr("Approvata"), rifiutata: tr("Rifiutata"),
    annullata: tr("Annullata"), revocata: tr("Revocata"),
  };

  const set = (k: keyof HrAssenza, v: any) => setForm((f) => ({ ...f, [k]: v }));
  const setData = (k: "data_inizio" | "data_fine", v: string) => setForm((f) => {
    const next = { ...f, [k]: v };
    if (!aMano.current) next.giorni = giorniDelPeriodo(next.data_inizio, next.data_fine);
    return next;
  });
  const setGiorni = (v: string) => {
    aMano.current = v !== "";
    set("giorni", v === "" ? null : Number(v));
  };
  const apri = (a: Partial<HrAssenza>) => {
    aMano.current = giorniScrittiAMano(a);
    caricato.current = null;
    setForm(a); setFile(null); setOpen(true);
  };

  const save = async () => {
    if (!canEdit || inCorso.current) return;
    if (!form.data_inizio) { toast.error(tr("Inserisci la data di inizio")); return; }
    if (form.data_fine && form.data_fine < form.data_inizio) {
      toast.error(tr("La data di fine non può precedere la data di inizio"));
      return;
    }
    inCorso.current = true;
    setBusy(true);
    try {
      const patch: Partial<HrAssenza> = { ...form, giorni: form.giorni ?? giorniDelPeriodo(form.data_inizio, form.data_fine) };
      if (file) {
        if (caricato.current?.file !== file) {
          try {
            const up = await uploadHrFile(companyId, profiloId, file);
            caricato.current = { file, path: up.path, name: up.name };
          } catch (e) {
            toast.error(e instanceof Error ? e.message : tr("Errore"));
            return;
          }
        }
        patch.certificato_path = caricato.current.path; patch.certificato_name = caricato.current.name;
      }
      // L'avviso di un salvataggio non riuscito lo dà già useUpsertHrAssenza.
      try { await upsert.mutateAsync(patch); setOpen(false); } catch { /* già detto a schermo */ }
    } finally {
      inCorso.current = false;
      setBusy(false);
    }
  };

  const download = async (a: HrAssenza) => {
    if (!a.certificato_path) return;
    const aperto = await apriDocumentoDopoAttesa(() => getHrFileUrl(a.certificato_path!), a.certificato_path.split('/').pop());
    if (!aperto) toast.error(tr("Certificato non disponibile"));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{tr("Assenze e malattie")}</h3>
          <p className="text-xs text-muted-foreground">{tr("Qui si registrano malattie, infortuni e congedi. Ferie e permessi arrivano dalle Richieste e, una volta approvati, scalano il saldo.")}</p>
        </div>
        {canEdit && (
          <Button size="sm" variant="outline" className="shrink-0 max-sm:h-11" onClick={() => apri(EMPTY)}>
            <Plus className="h-4 w-4 mr-1" />{tr("Aggiungi")}
          </Button>
        )}
      </div>

      {eventi.isError && <HrQueryError label={tr("Malattie e congedi non caricati")} onRetry={() => eventi.refetch()} />}
      {richieste.isError && <HrQueryError label={tr("Ferie e permessi dalle Richieste non caricati")} onRetry={() => richieste.refetch()} />}

      {inCaricamento ? (
        <div role="status" aria-label={tr("Caricamento assenze")} className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : voci.length === 0 ? (
        !conErrore && (
          <div className="text-center py-8 text-sm text-muted-foreground">
            <HeartPulse className="h-8 w-8 mx-auto mb-2 opacity-40" />
            {tr("Nessuna assenza registrata.")}
          </div>
        )
      ) : (
        <div className="space-y-2">
          {voci.map((voce) => {
            if (voce.origine === "richiesta") {
              const r = voce.richiesta;
              return (
                <div key={voce.chiave} className="rounded-lg border p-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{nomiRichieste[r.tipo as TipoRichiestaAssenza]}</span>
                    <Badge variant="outline" className={CLASSE_STATO[r.stato]}>{nomiStati[r.stato] ?? r.stato}</Badge>
                    {r.ore_richieste != null && <span className="text-xs text-muted-foreground">{tr("· {ore} ore", { ore: String(r.ore_richieste) })}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-muted-foreground mt-1">
                    <span>{fmt(r.data_inizio)}{r.data_fine && r.data_fine !== r.data_inizio ? ` → ${fmt(r.data_fine)}` : ""}</span>
                    <Link to="/azienda/personale?tab=richieste" className="inline-flex items-center font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11">
                      {tr("Gestisci in Richieste")}
                    </Link>
                  </div>
                </div>
              );
            }
            const a = voce.evento;
            return (
              <div key={voce.chiave} className="flex items-start gap-2 rounded-lg border p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{tr(tipoAssenzaLabel(a.tipo))}</span>
                    {a.giorni != null && <span className="text-xs text-muted-foreground">{tr("· {giorni} gg", { giorni: String(a.giorni ?? "") })}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {fmt(a.data_inizio)}{a.data_fine ? ` → ${fmt(a.data_fine)}` : ""}
                    {a.protocollo && <>{" "}{tr("· prot. {protocollo}", { protocollo: String(a.protocollo ?? "") })}</>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {a.certificato_path && (
                    <Button size="icon" variant="ghost" className={AZIONE} onClick={() => download(a)} title={tr("Certificato")} aria-label={tr("Certificato")}>
                      <Download className="h-4 w-4" />
                    </Button>
                  )}
                  {canEdit && (
                    <>
                      <Button size="icon" variant="ghost" className={AZIONE} onClick={() => apri(a)} title={tr("Modifica")} aria-label={tr("Modifica")}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="icon" variant="ghost" className={`${AZIONE} text-destructive`} disabled={del.isPending} title={tr("Elimina")} aria-label={tr("Elimina")}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{tr("Eliminare l'assenza?")}</AlertDialogTitle>
                            <AlertDialogDescription>{tr("{tipo} del {data_inizio}. Irreversibile.", { tipo: tr(tipoAssenzaLabel(a.tipo)), data_inizio: fmt(a.data_inizio) })}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => del.mutate(a)}>{tr("Elimina")}</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={(v) => { if (!v && inCorso.current) return; setOpen(v); }}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form.id ? tr("Modifica assenza") : tr("Nuova assenza")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="assenza-tipo">{tr("Tipo")}</Label>
              <UniformSelect id="assenza-tipo" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.tipo ?? "malattia"} onChange={(e) => set("tipo", e.target.value)}>
                {TIPO_ASSENZA.filter((t) => !DA_RICHIESTE.has(t.value) || t.value === form.tipo).map((t) => <option key={t.value} value={t.value}>{tr(t.label)}</option>)}
              </UniformSelect>
            </div>
            <div className="grid grid-cols-2 gap-3 max-[380px]:grid-cols-1">
              <div className="min-w-0">
                <Label htmlFor="assenza-dal">{tr("Dal *")}</Label>
                <Input id="assenza-dal" type="date" value={form.data_inizio ?? ""} onChange={(e) => setData("data_inizio", e.target.value)} required />
              </div>
              <div className="min-w-0">
                <Label htmlFor="assenza-al">{tr("Al")}</Label>
                <Input id="assenza-al" type="date" value={form.data_fine ?? ""} onChange={(e) => setData("data_fine", e.target.value)} />
              </div>
              <div className="min-w-0">
                <Label htmlFor="assenza-giorni">{tr("Giorni")}</Label>
                <Input id="assenza-giorni" type="number" step="0.5" value={form.giorni ?? ""} placeholder={String(giorniDelPeriodo(form.data_inizio, form.data_fine) ?? "")}
                  onChange={(e) => setGiorni(e.target.value)} />
              </div>
              <div className="min-w-0">
                <Label htmlFor="assenza-protocollo">{tr("Protocollo INPS")}</Label>
                <Input id="assenza-protocollo" value={form.protocollo ?? ""} onChange={(e) => set("protocollo", e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="assenza-certificato">{tr("Certificato")} {form.certificato_name && <span className="text-xs text-muted-foreground">{tr("(attuale: {certificato_name})", { certificato_name: String(form.certificato_name ?? "") })}</span>}</Label>
              <div className="flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-muted-foreground shrink-0" />
                <Input id="assenza-certificato" type="file" accept=".pdf,.jpg,.jpeg,.png,.heic" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
            </div>
            <div>
              <Label htmlFor="assenza-note">{tr("Note")}</Label>
              <Textarea id="assenza-note" rows={2} value={form.note ?? ""} onChange={(e) => set("note", e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>{tr("Annulla")}</Button>
            <Button onClick={save} disabled={saving || !canEdit}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}{tr("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

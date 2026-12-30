/**
 * Storico del mezzo: chi l'ha avuto e su quale cantiere, periodo per periodo.
 * I periodi li scrive il database a ogni cambio di assegnazione; quelli di
 * prima di usare l'app si aggiungono a mano. In cima: chi aveva il mezzo un
 * certo giorno, per le multe.
 */
import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useEliminaPeriodo, useMezzoAssegnazioni, useSalvaPeriodo, type PeriodoConNomi } from "@/hooks/useMezzi";
import { formatData, giornoItaliano, oggiIso, periodiDelGiorno } from "@/types/mezzi";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const NESSUNO = "__nessuno__";

function descriviPeriodo(p: PeriodoConNomi, t: ReturnType<typeof useT>): string {
  const parti = [p.persona, p.commessa ? t("cantiere {commessa}", { commessa: p.commessa }) : null, p.su_mezzo_nome ? t("su {mezzo}", { mezzo: p.su_mezzo_nome }) : null];
  return parti.filter(Boolean).join(" · ") || t("Nessuno");
}

interface Props {
  mezzoId: string;
  puoModificare: boolean;
  /** Di un attrezzo non si cercano multe, ma chi l'aveva quando si è rotto o è sparito. */
  attrezzo?: boolean;
}

export function MezzoStoricoSection({ mezzoId, puoModificare, attrezzo = false }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const { data: periodi, isSuccess, isError, fetchStatus, isPlaceholderData, refetch } = useMezzoAssegnazioni(mezzoId);
  // Un risultato già in cache può appartenere a una lettura precedente.
  const puoLeggere = !!companyId && !!mezzoId;
  const storicoPronto = puoLeggere && isSuccess && fetchStatus === "idle" && !isPlaceholderData;
  const { data: profili = [] } = useAllHrProfili();
  const salva = useSalvaPeriodo(mezzoId);
  const elimina = useEliminaPeriodo();

  const [giorno, setGiorno] = useState("");
  const [aperto, setAperto] = useState(false);
  const [persona, setPersona] = useState<string | null>(null);
  const [commessa, setCommessa] = useState<string | null>(null);
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [note, setNote] = useState("");
  const [daEliminare, setDaEliminare] = useState<PeriodoConNomi | null>(null);

  const trovati = useMemo(
    () => giorno && storicoPronto ? periodiDelGiorno(periodi, giorno) : null,
    [giorno, storicoPronto, periodi],
  );

  const nuovo = () => {
    setPersona(null);
    setCommessa(null);
    setDal("");
    setAl("");
    setNote("");
    setAperto(true);
  };

  const datiValidi = !!dal && !!al && al >= dal && al <= oggiIso() && (!!persona || !!commessa);

  const salvaPeriodo = async () => {
    try {
      await salva.mutateAsync({
        hr_profilo_id: persona,
        order_id: commessa,
        // Da inizio a fine giornata, in ora locale (italiana per chi usa l'app).
        dal: new Date(`${dal}T00:00:00`).toISOString(),
        al: new Date(`${al}T23:59:59`).toISOString(),
        note: note.trim() || null,
      });
      setAperto(false);
    } catch {
      // l'errore lo mostra la mutation
    }
  };

  return (
    <section className="min-w-0 space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-sm font-semibold" title={t("Ogni cambio di persona o di cantiere si segna da solo.")}>{t("Chi l'ha avuto e dove")}</h3>
        {puoModificare && (
          <Button size="sm" variant="outline" onClick={nuovo} className="h-8 shrink-0">
            <Plus className="mr-1 h-4 w-4" />{t("Periodo passato")}
          </Button>
        )}
      </div>

      <div className="rounded-xl border bg-card px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Label htmlFor="storico-giorno" className="text-[13px] font-medium">{t("Chi ce l'aveva il giorno…")}</Label>
          <Input id="storico-giorno" type="date" value={giorno} max={oggiIso()} onChange={(e) => setGiorno(e.target.value)} className="h-8 w-40" />
          {giorno ? (
            <Button variant="ghost" size="icon" className="size-8" onClick={() => setGiorno("")} aria-label={t("Cancella la data")}>
              <X className="h-4 w-4" />
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground max-sm:hidden">{attrezzo ? t("Per esempio quando si è rotto.") : t("Per esempio la data di una multa.")}</span>
          )}
        </div>
        {trovati && (
          <div className="mt-2 border-t pt-2 text-sm" aria-live="polite">
            {trovati.length === 0 ? (
              <p className="text-muted-foreground">{t("Il {giorno} non risulta assegnato a nessuno.", { giorno: formatData(giorno) })}</p>
            ) : (
              <ul className="space-y-1">
                {trovati.map((p) => (
                  <li key={p.id} className="font-medium">
                    {descriviPeriodo(p, t)}
                    <span className="font-normal text-muted-foreground">
                      {" "}({p.al ? t("dal {dal} al {al}", { dal: formatData(giornoItaliano(p.dal)), al: formatData(giornoItaliano(p.al)) }) : t("dal {dal}, ancora adesso", { dal: formatData(giornoItaliano(p.dal)) })})
                    </span>
                  </li>
                ))}
                {trovati.length > 1 && (
                  <li className="text-xs text-muted-foreground">{t("Quel giorno è passato di mano: controlla l'ora.")}</li>
                )}
              </ul>
            )}
          </div>
        )}
      </div>

      {!puoLeggere ? (
        <p role="status" className="text-sm text-muted-foreground">{t("Dati non disponibili")}</p>
      ) : isError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {t("Non riesco a caricare lo storico.")}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void refetch()}>{t("Riprova")}</button>
        </div>
      ) : !storicoPronto ? (
        <div role="status" className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          <span className="sr-only">{t("Caricamento…")}</span>
        </div>
      ) : periodi.length === 0 ? (
        <div className="rounded-xl border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          {t("Ancora nessun periodo: si aggiunge da solo quando lo assegni a una persona o a un cantiere.")}
        </div>
      ) : (
        <ol className="divide-y rounded-xl border bg-card">
          {periodi.map((p) => (
            <li key={p.id} className="flex min-h-10 items-center gap-2 px-3 py-1.5 text-sm">
              <span className={cn("size-2 shrink-0 rounded-full", p.al ? "bg-slate-300 dark:bg-slate-600" : "bg-emerald-500")} aria-hidden="true" />
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                <span className="min-w-0 font-medium">{descriviPeriodo(p, t)}</span>
                <span className={cn("text-xs tabular-nums", p.al ? "text-muted-foreground" : "font-medium text-emerald-700 dark:text-emerald-300")}>
                  {p.al ? `${formatData(giornoItaliano(p.dal))} – ${formatData(giornoItaliano(p.al))}` : t("Adesso, dal {data}", { data: formatData(giornoItaliano(p.dal)) })}
                </span>
                {p.note && <span className="w-full text-xs text-muted-foreground">{p.note}</span>}
              </div>
              {puoModificare && p.al && (
                <Button size="icon" variant="ghost" className="size-8 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setDaEliminare(p)} aria-label={t("Elimina il periodo")}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Periodo passato")}</DialogTitle>
            <DialogDescription>{t("Per ricostruire chi ce l'aveva prima di usare l'app.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="periodo-persona">{t("Persona")}</Label>
              <Select value={persona ?? NESSUNO} onValueChange={(v) => setPersona(v === NESSUNO ? null : v)}>
                <SelectTrigger id="periodo-persona"><SelectValue placeholder={t("Nessuno")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUNO}>{t("Nessuno")}</SelectItem>
                  {profili.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{[p.cognome, p.nome].filter(Boolean).join(" ")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("Cantiere (commessa)")}</Label>
              <OrderSelectCombobox
                companyId={companyId ?? undefined}
                value={commessa ?? undefined}
                onChange={(id) => setCommessa(id)}
                placeholder={t("Nessun cantiere")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="periodo-dal">{t("Dal")}</Label>
                <Input id="periodo-dal" type="date" value={dal} max={oggiIso()} onChange={(e) => setDal(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="periodo-al">{t("Al")}</Label>
                <Input id="periodo-al" type="date" value={al} max={oggiIso()} onChange={(e) => setAl(e.target.value)} />
              </div>
            </div>
            {dal && al && al < dal && <p className="text-sm text-red-700">{t("La fine viene prima dell'inizio: controlla le date.")}</p>}
            {!persona && !commessa && <p className="text-xs text-muted-foreground">{t("Scegli almeno una persona o un cantiere.")}</p>}
            <div className="space-y-1.5">
              <Label htmlFor="periodo-note">{t("Note")}</Label>
              <Textarea id="periodo-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button onClick={salvaPeriodo} disabled={!datiValidi || salva.isPending}>
              {salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daEliminare} onOpenChange={(o) => !o && setDaEliminare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare il periodo?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {daEliminare ? t("{periodo}, dal {data}", { periodo: descriviPeriodo(daEliminare, t), data: formatData(giornoItaliano(daEliminare.dal)) }) : ""}{". "}{t("Serve solo per correggere uno storico sbagliato.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => daEliminare && elimina.mutate(daEliminare.id)}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

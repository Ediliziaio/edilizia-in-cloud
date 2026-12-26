import { useState } from "react";
import { format, parseISO } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { oggiLocale } from "@/hooks/useStatisticheIscrizioniCorsi";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { pubblicato, puntoIscrizione, type Corso, type PuntoIscrizione } from "@/lib/formazione/corsi";
import { assignPortalCourseToUsers, listPortalCourseProgress, unassignPortalCourse, type PortalCoursePersonProgress } from "@/lib/portalLearningApi";
import { cn } from "@/lib/utils";
import { AssegnaDialog } from "./AssegnaDialog";

const ORDINE: Record<PuntoIscrizione, number> = { in_ritardo: 0, da_iniziare: 1, in_corso: 2, finito: 3 };

const giorno = (data: string) => format(parseISO(data.slice(0, 10)), "d MMM yyyy", { locale: dateFnsCampo() });

export function PersoneCorso({ companyId, userId, corso }: { companyId: string; userId: string | null; corso: Corso }) {
  const t = useT();
  const qc = useQueryClient();
  const [assegna, setAssegna] = useState(false);
  const [scadenza, setScadenza] = useState<PortalCoursePersonProgress | null>(null);
  const [tolgo, setTolgo] = useState<string | null>(null);
  const oggi = oggiLocale();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["portal-course-progress", companyId, corso.id],
    queryFn: () => listPortalCourseProgress(companyId, corso.id),
    staleTime: 30_000,
  });
  const persone = (data ?? [])
    .map((p) => ({ ...p, punto: puntoIscrizione(p, oggi) }))
    .sort((a, b) => ORDINE[a.punto] - ORDINE[b.punto] || a.name.localeCompare(b.name, "it"));

  const aggiorna = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["portal-course-progress", companyId, corso.id] }),
    qc.invalidateQueries({ queryKey: ["portal-all-enrollments", companyId] }),
  ]);

  const togli = async (persona: PortalCoursePersonProgress) => {
    setTolgo(persona.userId);
    try {
      await unassignPortalCourse(companyId, corso.id, persona.userId);
      await aggiorna();
    } catch {
      toast.error(t("Non è stato possibile togliere il corso a {name}. Riprova.", { name: persona.name }));
    } finally {
      setTolgo(null);
    }
  };

  const dice = (p: (typeof persone)[number]) => {
    if (p.punto === "finito") return p.completedAt ? t("Finito il {data}", { data: giorno(p.completedAt) }) : t("Finito");
    const quanto = p.progressPercent > 0 ? t("Fatto al {n}%", { n: p.progressPercent }) : t("Da iniziare");
    return !p.dueAt ? quanto : `${quanto} · ${p.punto === "in_ritardo" ? t("era da finire entro il {data}", { data: giorno(p.dueAt) }) : t("entro il {data}", { data: giorno(p.dueAt) })}`;
  };

  const finiti = persone.filter((p) => p.punto === "finito").length;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      {persone.length > 0 && <p className="text-sm font-medium">{t("Finito da {finiti} su {tutti}", { finiti, tutti: persone.length })}</p>}
      {!pubblicato(corso) && <p className="text-sm text-muted-foreground">{t("Il corso è in bozza: chi lo riceve lo vedrà quando lo pubblichi.")}</p>}
      <Button type="button" size="sm" className="ml-auto" variant={pubblicato(corso) ? "default" : "outline"} onClick={() => setAssegna(true)} disabled={!data}><UserPlus className="mr-1.5 h-4 w-4" />{t("Assegna")}</Button>
    </div>
    {isError ? <HrQueryError label={t("Elenco delle persone non disponibile")} onRetry={refetch} />
      : isLoading ? <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Carico…")}</p>
      : !persone.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessuno ha ancora questo corso.")}</p>
      : <ul className="divide-y rounded-lg border">{persone.map((p) => <li key={p.userId} className="flex items-center gap-3 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{p.name}</p>
          <p className={cn("text-xs text-muted-foreground", p.punto === "in_ritardo" && "text-destructive", p.punto === "finito" && "text-emerald-700 dark:text-emerald-400")}>{dice(p)}</p>
        </div>
        {p.punto !== "finito" && <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setScadenza(p)} aria-label={t("Scadenza per {name}", { name: p.name })}>{t("Scadenza")}</Button>}
        {/* Si toglie solo a chi non ha cominciato: quello che uno ha già fatto resta. */}
        {p.status === "assegnato" && p.progressPercent === 0 && <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-destructive hover:text-destructive" disabled={tolgo === p.userId} onClick={() => void togli(p)} aria-label={t("Togli il corso a {name}", { name: p.name })}>{t("Togli")}</Button>}
      </li>)}</ul>}

    {assegna && <AssegnaDialog companyId={companyId} userId={userId} corso={corso} gia={persone.map((p) => p.userId)} onFatto={aggiorna} onClose={() => setAssegna(false)} />}
    {scadenza && <ScadenzaDialog persona={scadenza} onClose={() => setScadenza(null)} onSalva={async (data) => {
      await assignPortalCourseToUsers(companyId, corso.id, [scadenza.userId], userId, data);
      await aggiorna();
    }} />}
  </div>;
}

function ScadenzaDialog({ persona, onSalva, onClose }: { persona: PortalCoursePersonProgress; onSalva: (data: string | null) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [data, setData] = useState(persona.dueAt?.slice(0, 10) ?? "");
  const [salvo, setSalvo] = useState(false);
  const salva = async () => {
    setSalvo(true);
    try {
      await onSalva(data || null);
      onClose();
    } catch {
      toast.error(t("Scadenza non salvata. Riprova."));
      setSalvo(false);
    }
  };
  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !salvo) onClose(); }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>{t("Scadenza")}</DialogTitle><DialogDescription>{persona.name}</DialogDescription></DialogHeader>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void salva(); }}>
        <div className="grid gap-1.5"><Label htmlFor="scadenza-corso">{t("Da finire entro")}</Label><Input id="scadenza-corso" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
        <p className="text-xs text-muted-foreground">{t("Lascia vuoto per non mettere scadenza.")}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={salvo} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="submit" disabled={salvo}>{salvo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Salva")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

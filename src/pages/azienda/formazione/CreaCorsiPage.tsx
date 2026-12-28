import { PassoGuida } from "@/components/guide/Guide";
import SchedaManuale from "@/components/guide/SchedaManuale";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useMemo, useState } from "react";
import { MoreHorizontal, Search, SquarePen } from "lucide-react";
import { toast } from "sonner";
import { CorsoDialog, type SchedaCorso } from "@/components/formazione/corsi/CorsoDialog";
import { EliminaCorsoDialog } from "@/components/formazione/corsi/EliminaCorsoDialog";
import { NuovoCorsoDialog } from "@/components/formazione/corsi/NuovoCorsoDialog";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { AvvisoSoloDaComputer } from "@/components/mobile/SoloDaComputer";
import { RICERCA_BARRA, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCorsiAzienda } from "@/hooks/useCorsiAzienda";
import { usePermissions } from "@/hooks/usePermissions";
import { oggiLocale, useStatisticheIscrizioniCorsi } from "@/hooks/useStatisticheIscrizioniCorsi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AREE, PER_CHI, corsoDuplicato, eEsempio, filtraCorsi, pubblicato, puntoIscrizione, type Corso, type FiltroStato } from "@/lib/formazione/corsi";
import type { PortalArea } from "@/lib/portalLearningApi";
import { cn } from "@/lib/utils";

type Finestra = { tipo: "nuovo" } | { tipo: "corso"; id: string; origine: Corso["sourceType"]; scheda: SchedaCorso } | { tipo: "elimina"; id: string };

export default function CreaCorsiPage() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  // Dal telefono i corsi si guardano, non si creano (regola dell'utente, 25/09/2026). Il tablet no.
  if (useIsMobile()) {
    return <PaginaAzienda titolo={t("Crea corsi")} icona={SquarePen}><AvvisoSoloDaComputer titolo={t("I corsi si creano da computer o tablet")} azione={permessi.canViewFormazione ? { etichetta: t("Vedi i corsi"), to: "/azienda/formazione" } : undefined} /></PaginaAzienda>;
  }
  // La chiave fa ripartire tutto da capo se si passa a un'altra azienda: le modifiche in sospeso restano della prima.
  return effectiveCompany?.id ? <ElencoCorsi key={effectiveCompany.id} companyId={effectiveCompany.id} userId={user?.id ?? null} /> : null;
}

const COLONNE = "grid grid-cols-[minmax(0,1fr)_7rem_6rem_9rem_7rem_2.25rem] items-center gap-3 px-4";

function ElencoCorsi({ companyId, userId }: { companyId: string; userId: string | null }) {
  const t = useT();
  const { query, corsi, stato, modifica, salva, crea, elimina } = useCorsiAzienda(companyId);
  const ids = useMemo(() => corsi.map((c) => c.id), [corsi]);
  const { metrics, query: iscrizioni } = useStatisticheIscrizioniCorsi(companyId, ids);
  // La prima scadenza ancora aperta di ogni corso: chi l'ha già finito non conta.
  const entro = useMemo(() => {
    const mappa = new Map<string, string>(), oggi = oggiLocale();
    for (const e of iscrizioni.data ?? []) {
      const data = e.dueAt?.slice(0, 10);
      if (data && puntoIscrizione(e, oggi) !== "finito" && data < (mappa.get(e.courseId) ?? "9999")) mappa.set(e.courseId, data);
    }
    return mappa;
  }, [iscrizioni.data]);
  const [testo, setTesto] = useState("");
  const [filtro, setFiltro] = useState<FiltroStato>("tutti");
  const [area, setArea] = useState<PortalArea | "tutte">("tutte");
  const [finestra, setFinestra] = useState<Finestra | null>(null);
  const chiudi = () => setFinestra(null);

  const visti = filtraCorsi(corsi, { testo, stato: filtro, area });
  const inFinestra = finestra && finestra.tipo !== "nuovo"
    ? corsi.find((c) => c.id === finestra.id && (finestra.tipo === "elimina" ? c.sourceType !== "platform" : c.sourceType === finestra.origine)) : undefined;

  const apri = (corso: Corso, scheda: SchedaCorso = "contenuti") => setFinestra({ tipo: "corso", id: corso.id, origine: corso.sourceType, scheda });
  const duplica = async (corso: Corso) => {
    const copia = corsoDuplicato(corso, companyId);
    try {
      await crea(copia);
      apri(copia);
    } catch {
      toast.error(t("Corso non duplicato. Riprova."));
    }
  };

  const persone = (corso: Corso) => {
    const m = metrics?.get(corso.id);
    if (!m) return "—";
    if (!m.assegnati) return <span className="text-muted-foreground">{t("Nessuno")}</span>;
    return <>{t("Finito da {finiti} su {tutti}", { finiti: m.finiti, tutti: m.assegnati })}{m.inRitardo > 0 && <span className="block text-xs text-destructive">{t("{n} in ritardo", { n: m.inRitardo })}</span>}</>;
  };

  return <PaginaAzienda titolo={t("Crea corsi")} icona={SquarePen}
    filtri={corsi.length > 0 && <>
        <div className={RICERCA_BARRA}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={t("Cerca un corso")} aria-label={t("Cerca un corso")} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={filtro} onValueChange={(v) => setFiltro(v as FiltroStato)}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "w-[140px]")} aria-label={t("Stato")}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="tutti">{t("Tutti gli stati")}</SelectItem><SelectItem value="pubblicati">{t("Pubblicati")}</SelectItem><SelectItem value="bozze">{t("Bozze")}</SelectItem></SelectContent>
        </Select>
        <Select value={area} onValueChange={(v) => setArea(v as PortalArea | "tutte")}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "w-[140px]")} aria-label={t("Area")}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="tutte">{t("Tutte le aree")}</SelectItem>{(Object.keys(AREE) as PortalArea[]).map((a) => <SelectItem key={a} value={a}>{t(AREE[a])}</SelectItem>)}</SelectContent>
        </Select>
      </>}
    nuovo={{ etichetta: t("Nuovo corso"), disabled: !query.isSuccess, onClick: () => setFinestra({ tipo: "nuovo" }) }}>

    <SchedaManuale />
    {query.isSuccess && <PassoGuida testi={{ gestisci: !corsi.length
      ? "Non ci sono corsi da gestire. Verifica con il responsabile prima di crearne uno."
      : !visti.length ? "Cancella la ricerca e seleziona Tutti gli stati e Tutte le aree."
      : "Cerca per titolo e apri il corso. Controlla lo stato e le etichette Esempio o Edilizia in Cloud prima di modificarlo o duplicarlo."
    }} />}
    {query.isError && !query.data ? <HrQueryError label={t("Corsi non disponibili")} onRetry={query.refetch} />
      : query.isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      : !corsi.length ? <div className="rounded-xl border border-dashed px-6 py-12 text-center">
        <p className="font-medium">{t("Non hai ancora nessun corso")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("Parti da un modello o da zero: aggiungi file, link e testi, poi scegli a chi darlo.")}</p>
      </div>
      : !visti.length ? <p className="rounded-xl border px-6 py-10 text-center text-sm text-muted-foreground">{t("Nessun corso trovato.")}</p>
      : <div className="overflow-hidden rounded-xl border bg-card">
        <div className={cn(COLONNE, "border-b bg-muted/40 py-2 text-xs font-medium text-muted-foreground")}>
          <span>{t("Corso")}</span><span>{t("Per chi")}</span><span>{t("Stato")}</span><span>{t("Persone")}</span><span>{t("Entro il")}</span><span />
        </div>
        <ul className="divide-y">{visti.map((corso) => {
          const suo = corso.sourceType !== "platform", n = corso.assets.length;
          return <li key={`${corso.sourceType}-${corso.id}`} className={cn(COLONNE, "py-2.5 text-sm hover:bg-muted/30")}>
            <button type="button" className="min-w-0 text-left" onClick={() => apri(corso)}>
              <span className="flex items-center gap-2"><span className="truncate font-medium hover:underline">{corso.title.trim() || t("Corso senza titolo")}</span>
                {!suo && <Badge variant="outline" className="shrink-0 font-normal">Edilizia in Cloud</Badge>}
                {eEsempio(corso) && <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground" title={t("È arrivato già pronto come esempio: cambialo o eliminalo.")}>{t("Esempio")}</Badge>}</span>
              <span className="block truncate text-xs text-muted-foreground">{t(AREE[corso.area])} · {n === 1 ? t("1 contenuto") : t("{n} contenuti", { n })}</span>
            </button>
            <span>{t(PER_CHI[corso.audience])}</span>
            <span className={cn("text-xs font-medium", pubblicato(corso) ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{pubblicato(corso) ? t("Pubblicato") : t("Bozza")}</span>
            <button type="button" className="rounded text-left hover:underline" onClick={() => apri(corso, "persone")} aria-label={t("Persone di «{title}»", { title: corso.title })}>{persone(corso)}</button>
            <span className={cn("whitespace-nowrap tabular-nums", (entro.get(corso.id) ?? "9999") < oggiLocale() && "text-destructive")}>{entro.has(corso.id) ? entro.get(corso.id)!.split("-").reverse().join("/") : <span className="text-muted-foreground">—</span>}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Altro su «{title}»", { title: corso.title })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => apri(corso)}>{suo ? t("Modifica") : t("Apri")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => apri(corso, "persone")}>{t("Assegna")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void duplica(corso)}>{t("Duplica")}</DropdownMenuItem>
                {suo && <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setFinestra({ tipo: "elimina", id: corso.id })}>{t("Elimina")}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>;
        })}</ul>
      </div>}

    {finestra?.tipo === "nuovo" && <NuovoCorsoDialog onClose={chiudi} onCrea={async (corso) => { await crea(corso); apri(corso); }} />}
    {finestra?.tipo === "corso" && inFinestra && <CorsoDialog key={`${inFinestra.sourceType}-${inFinestra.id}`} companyId={companyId} userId={userId} corso={inFinestra} scheda={finestra.scheda} stato={stato(inFinestra.id)} assegnati={metrics?.get(inFinestra.id)?.assegnati ?? 0}
      onCambia={(cambia) => modifica(inFinestra.id, cambia)} onRiprova={() => void salva(inFinestra.id)} onDuplica={() => duplica(inFinestra)}
      onClose={() => { void salva(inFinestra.id); chiudi(); }} />}
    {finestra?.tipo === "elimina" && inFinestra && <EliminaCorsoDialog corso={inFinestra} assegnati={metrics?.get(inFinestra.id)?.assegnati ?? null} onClose={chiudi} onElimina={() => elimina(inFinestra.id)}
      onBozza={() => { modifica(inFinestra.id, (c) => ({ ...c, status: "bozza" })); chiudi(); toast.success(t("Corso di nuovo in bozza: non lo vede più nessuno")); }} />}
  </PaginaAzienda>;
}

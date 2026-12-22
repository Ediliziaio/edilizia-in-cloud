import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Plus, Search, UserCheck } from "lucide-react";
import { FermiCantiereUfficio } from "@/components/personale/FermiCantiereUfficio";
import { SpeseCantiereUfficio } from "@/components/personale/SpeseCantiereUfficio";
import { ChiApprovaDialog } from "@/components/personale/richieste/ChiApprovaDialog";
import { DettaglioRichiesta } from "@/components/personale/richieste/DettaglioRichiesta";
import { NuovaRichiestaDialog } from "@/components/personale/richieste/NuovaRichiestaDialog";
import { RichiestaRow } from "@/components/personale/richieste/RichiestaRow";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useLoadingTimeout } from "@/hooks/useLoadingTimeout";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { usePermissions } from "@/hooks/usePermissions";
import { useRichieste } from "@/hooks/useRichieste";
import { useRegoleRichieste } from "@/hooks/useRichiesteEstese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { assenzeSovrapposte, gruppiRichieste, nomeRichiedente, vistaDi, type VistaRichieste } from "@/lib/personale/richieste";
import { nomeTipoRichiesta } from "@/lib/personale/tipiRichiesta";
import { cn } from "@/lib/utils";

const VISTE: { id: VistaRichieste; label: string }[] = [
  { id: "da_decidere", label: "Da decidere" },
  { id: "approvate", label: "Approvate" },
  { id: "chiuse", label: "Chiuse" },
  { id: "tutte", label: "Tutte" },
];
const VUOTO: Record<VistaRichieste, string> = {
  da_decidere: "Nessuna richiesta da decidere.",
  approvate: "Nessuna richiesta approvata.",
  chiuse: "Nessuna richiesta rifiutata o annullata.",
  tutte: "Ancora nessuna richiesta.",
};
const SCHERMO_LARGO = "(min-width: 1024px)";

/** Da 1024px il dettaglio sta accanto all'elenco; sotto si apre in un pannello. */
function useSchermoLargo() {
  const [largo, setLargo] = useState(() => window.matchMedia(SCHERMO_LARGO).matches);
  useEffect(() => {
    const m = window.matchMedia(SCHERMO_LARGO);
    const cambia = () => setLargo(m.matches);
    cambia();
    m.addEventListener("change", cambia);
    return () => m.removeEventListener("change", cambia);
  }, []);
  return largo;
}

export function TabRichieste({ richiestaIniziale, rimuoviRichiestaIniziale }: {
  richiestaIniziale?: string | null;
  rimuoviRichiestaIniziale?: () => void;
} = {}) {
  const t = useT();
  const permissions = usePermissions();
  const canApprove = !permissions.isLoading && !permissions.solaLettura && permissions.isAdmin;
  const canCreate = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditPersone);
  const largo = useSchermoLargo();
  const [vistaScelta, setVistaScelta] = useState<VistaRichieste | null>(null);
  const [cerca, setCerca] = useState("");
  const [nuova, setNuova] = useState(false);
  const [chiApprova, setChiApprova] = useState(false);
  const companyId = useEffectiveCompanyId();
  const { disponibile, regole } = useRegoleRichieste(companyId);
  const [sceltaId, setSceltaId] = useState<string | null>(richiestaIniziale ?? null);
  // Un nuovo collegamento diretto (avviso, Presenze) apre la sua richiesta anche a pagina già aperta.
  const [collegata, setCollegata] = useState(richiestaIniziale);
  if (richiestaIniziale !== collegata) {
    setCollegata(richiestaIniziale);
    if (richiestaIniziale) { setSceltaId(richiestaIniziale); setVistaScelta(null); }
  }

  const { data: richieste = [], isLoading, isError, error, refetch, isFetching } = useRichieste();
  const { data: profili = [] } = useAllHrProfili();
  const loadingTimedOut = useLoadingTimeout(isLoading);
  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

  const conteggi = useMemo(() => {
    const n: Record<VistaRichieste, number> = { da_decidere: 0, approvate: 0, chiuse: 0, tutte: richieste.length };
    for (const r of richieste) n[vistaDi(r.stato)]++;
    return n;
  }, [richieste]);
  // Per chi approva: chi altro è già assente negli stessi giorni.
  const assenti = useMemo(() => new Map(richieste.filter((r) => r.stato === "in_attesa").map((r) => [r.id, assenzeSovrapposte(r, richieste)])), [richieste]);

  const scelta = richieste.find((r) => r.id === sceltaId);
  // Si parte da quello che c'è da fare; un collegamento diretto apre la vista di quella richiesta.
  const vista = vistaScelta ?? (richiestaIniziale && scelta ? vistaDi(scelta.stato) : conteggi.da_decidere || !conteggi.approvate ? "da_decidere" : "approvate");
  const gruppi = useMemo(() => {
    const s = cerca.trim().toLocaleLowerCase("it-IT");
    const trovate = !s ? richieste : richieste.filter((r) =>
      `${nomeRichiedente(r)} ${nomeTipoRichiesta(r.tipo)} ${t(nomeTipoRichiesta(r.tipo))} ${r.motivo ?? ""}`.toLocaleLowerCase("it-IT").includes(s));
    return gruppiRichieste(vista, trovate, oggi);
  }, [cerca, oggi, richieste, t, vista]);
  const visibili = gruppi.flatMap((g) => g.righe);
  // Su schermo largo c'è sempre una richiesta aperta: decisa una, si passa alla successiva.
  const aperta = largo ? visibili.find((r) => r.id === sceltaId) ?? visibili[0] : scelta;

  const chiudi = () => { setSceltaId(null); rimuoviRichiestaIniziale?.(); };
  const cambiaVista = (v: VistaRichieste) => { setVistaScelta(v); chiudi(); };
  const dettaglio = aperta && (
    <DettaglioRichiesta key={aperta.id} richiesta={aperta} profili={profili} assenti={assenti.get(aperta.id) ?? []} puoDecidere={canApprove}
      onDecisa={() => { setVistaScelta(vista); chiudi(); }} />
  );

  return (
    <div className="space-y-4 max-sm:space-y-3">
      {/* Gli scontrini mandati dal cantiere (24/11): si vedono solo se ce ne sono, e solo a chi approva. */}
      {canApprove && <SpeseCantiereUfficio />}
      {canApprove && <FermiCantiereUfficio />}

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("Richieste da mostrare")} className="flex max-w-full overflow-x-auto rounded-lg border bg-card p-0.5 max-sm:w-full">
          {VISTE.map((v) => (
            <button key={v.id} type="button" aria-pressed={vista === v.id} onClick={() => cambiaVista(v.id)}
              className={cn("flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary max-sm:flex-1 max-sm:px-1.5 max-sm:text-xs",
                vista === v.id ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:text-foreground", v.id === "tutte" && "max-sm:hidden")}>
              {t(v.label)}
              <span className={cn("tabular-nums", v.id === "da_decidere" && conteggi.da_decidere > 0 && "rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-800")}>{conteggi[v.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 sm:max-w-72">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="h-10 pl-9" aria-label={t("Cerca persona o tipo…")} placeholder={t("Cerca persona o tipo…")} value={cerca} onChange={(e) => setCerca(e.target.value)} />
        </div>
        {canApprove && disponibile && <Button variant="outline" className="ml-auto h-10 max-sm:px-3" onClick={() => setChiApprova(true)} aria-label={t("Chi approva le richieste")}><UserCheck className="size-4 sm:mr-1.5" /><span className="max-sm:hidden">{t("Chi approva")}</span></Button>}
        {canCreate && <Button className={cn("h-10 max-sm:px-3", !(canApprove && disponibile) && "ml-auto")} onClick={() => setNuova(true)} aria-label={t("Nuova richiesta")}><Plus className="size-4 sm:mr-1.5" /><span className="max-sm:hidden">{t("Nuova richiesta")}</span></Button>}
      </div>

      {isLoading && !loadingTimedOut ? (
        <p role="status" className="py-12 text-center text-sm text-muted-foreground">{t("Caricamento...")}</p>
      ) : isError || loadingTimedOut ? (
        <div className="rounded-xl border bg-card px-4 py-12 text-center">
          <AlertCircle className="mx-auto mb-3 size-10 text-amber-500" aria-hidden="true" />
          <p className="text-sm font-medium">{t("Richieste non caricate")}</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            {isError ? messaggioErrore(error, t("Dati temporaneamente non disponibili")) : t("La risposta sta impiegando troppo tempo. Puoi riprovare senza uscire dalla pagina.")}
          </p>
          <Button className="mt-4" size="sm" variant="outline" disabled={isFetching && !loadingTimedOut} onClick={() => refetch()}>{t("Riprova")}</Button>
        </div>
      ) : visibili.length === 0 ? (
        <div className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {cerca.trim() ? t("Nessuna richiesta trovata.") : t(VUOTO[vista])}
          {cerca.trim() && <Button variant="link" size="sm" onClick={() => setCerca("")}>{t("Azzera ricerca")}</Button>}
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
          <div className="overflow-hidden rounded-xl border bg-card">
            {gruppi.map((g) => (
              <section key={g.titolo} aria-label={g.titolo ? t(g.titolo) : undefined}>
                {g.titolo && (vista !== "da_decidere" || gruppi.length > 1) && <h3 className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">{t(g.titolo)} · {g.righe.length}</h3>}
                <div className="divide-y border-b last:border-b-0">
                  {g.righe.map((r) => <RichiestaRow key={r.id} richiesta={r} oggi={oggi} scelta={largo && aperta?.id === r.id} giaAssenti={Array.from(new Set(assenti.get(r.id)?.map((a) => a.nome)))} onClick={() => setSceltaId(r.id)} />)}
                </div>
              </section>
            ))}
          </div>
          {largo && <aside aria-label={t("Dettaglio richiesta")} className="sticky top-4 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border bg-card p-4">{dettaglio}</aside>}
        </div>
      )}

      {!largo && aperta && (
        <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
          <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("Richiesta")}</DialogTitle>
              <DialogDescription className="sr-only">{nomeRichiedente(aperta)}</DialogDescription>
            </DialogHeader>
            {dettaglio}
          </DialogContent>
        </Dialog>
      )}

      {chiApprova && companyId && <ChiApprovaDialog companyId={companyId} regole={regole} onClose={() => setChiApprova(false)} />}
      {nuova && <NuovaRichiestaDialog profili={profili} richieste={richieste} puoApprovare={canApprove} onClose={() => setNuova(false)}
        onCreata={(id) => { if (largo) { setVistaScelta(null); setSceltaId(id); } }} />}
    </div>
  );
}

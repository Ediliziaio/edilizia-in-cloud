/**
 * Prezzari regionali — libreria centrale, condivisa con tutte le aziende.
 *
 * Una riga per regione: quale edizione è in uso, se è di quest'anno, cosa manca.
 * Il dettaglio (voci, pubblica, archivia) sta nella scheda della regione; il
 * caricamento di un file, che si fa di rado, in `AggiungiPrezzarioDialog`.
 */
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronRight, ExternalLink, Library, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { HeroAurora } from "@/components/admin/HeroAurora";
import { AggiungiPrezzarioDialog } from "@/components/admin/prezzari/AggiungiPrezzarioDialog";
import { SchedaRegione } from "@/components/admin/prezzari/SchedaRegione";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { supabase } from "@/integrations/supabase/client";
import { prezzariPerRegione, type RigaRegione, type StatoEdizione } from "@/lib/prezzario/perRegione";
import { riferimentiEsterni } from "@/lib/prezzario/puc";
import { usePrezzarioFontiAdmin } from "@/lib/prezzario/queries";
import type { PrezzarioFonte, StatoFonte } from "@/lib/prezzario/tipi";

// prezzario_* non rigenerato nei tipi Supabase → client non tipizzato (come queries.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

const STATO: Record<StatoEdizione, { testo: string; classe: string }> = {
  manca: { testo: "Manca", classe: "bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-200" },
  bozza: { testo: "Bozza", classe: "bg-muted text-muted-foreground" },
  da_controllare: { testo: "Da controllare", classe: "bg-orange-100 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200" },
  prorogata: { testo: "Prorogata", classe: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200" },
  aggiornata: { testo: "Aggiornata", classe: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200" },
};

type Filtro = "tutte" | "da_fare" | "bozze";
const daFare = (r: RigaRegione) => r.stato === "manca" || r.stato === "da_controllare";

/** «Prezzario Toscana 2026 – Firenze» e altri nove diventano «10 prezzari, uno per provincia». */
function descrizione(r: RigaRegione): string {
  if (r.stato === "bozza") return r.bozze[0].nome;
  if (r.inUso.length === 0) return "Nessun prezzario pubblicato";
  if (r.inUso.length === 1) return r.inUso[0].nome;
  return r.regione === "Toscana" ? `${r.inUso.length} prezzari, uno per provincia` : `${r.inUso.length} prezzari`;
}

function Riga({ r, onApri }: { r: RigaRegione; onApri: () => void }) {
  const stato = STATO[r.stato];
  const extra = [
    r.bozze.length > 0 && `${r.bozze.length} ${r.bozze.length === 1 ? "bozza" : "bozze"}`,
    r.precedenti.length > 0 && `${r.precedenti.length} ${r.precedenti.length === 1 ? "edizione precedente" : "edizioni precedenti"}`,
  ].filter(Boolean).join(" · ");
  return (
    <li>
      <button type="button" onClick={onApri}
        className="grid w-full grid-cols-[1fr_auto_auto] items-center gap-x-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none md:grid-cols-[13rem_4rem_1fr_auto_auto] md:gap-x-5 md:px-4">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{r.regione}</span>
          <span className="block truncate text-xs text-muted-foreground md:hidden">{descrizione(r)}</span>
        </span>
        <span className={`hidden text-base font-semibold tabular-nums md:block ${r.anno === null ? "text-muted-foreground" : ""}`}>{r.anno ?? (r.stato === "bozza" ? r.bozze[0].anno : "—")}</span>
        <span className="hidden min-w-0 md:block">
          <span className="block truncate text-sm">{descrizione(r)}</span>
          {extra && <span className="block text-xs text-muted-foreground">{extra}</span>}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stato.classe}`}>{stato.testo}</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}

export default function PrezzariRegionali() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const { data: fonti, isLoading, error } = usePrezzarioFontiAdmin();
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const [cerca, setCerca] = useState("");
  const [aperta, setAperta] = useState<string | null>(null);
  // null = chiusa; "" = aperta senza regione scelta.
  const [aggiungi, setAggiungi] = useState<string | null>(null);
  // Un prezzario archiviato sparisce per TUTTE le aziende: si chiede conferma.
  const [archiviaTarget, setArchiviaTarget] = useState<PrezzarioFonte | null>(null);

  const annoCorrente = new Date().getFullYear();
  const { regioni, altre } = useMemo(() => prezzariPerRegione(fonti ?? [], annoCorrente), [fonti, annoCorrente]);
  const tutte = [...regioni, ...altre];

  const statoMutation = useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: StatoFonte }) => {
      const { error } = await sb().from("prezzario_fonte").update({ stato, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.stato === "pubblicato" ? "Prezzario pubblicato" : "Prezzario archiviato");
      void qc.invalidateQueries({ queryKey: ["prezzario", "fonti"] });
    },
    onError: (err) => {
      toast.error("Stato non aggiornato", { description: err instanceof Error ? err.message : "Errore sconosciuto." });
    },
  });

  // La route è già protetta da RequireSuperAdmin: qui lo stesso permesso delle altre pagine.
  if (!permissions.can_manage_companies) return <AccessDenied />;

  const testo = cerca.trim().toLocaleLowerCase("it");
  const visibile = (r: RigaRegione) =>
    (filtro === "tutte" || (filtro === "da_fare" ? daFare(r) : r.bozze.length > 0))
    && (!testo || `${r.regione} ${[...r.inUso, ...r.precedenti, ...r.bozze].map((f) => f.nome).join(" ")}`.toLocaleLowerCase("it").includes(testo));
  const righe = regioni.filter(visibile);
  const righeAltre = altre.filter(visibile);
  const conBozze = tutte.filter((r) => r.bozze.length > 0).length;
  const pronto = !isLoading && !error;
  const rigaAperta = tutte.find((r) => r.regione === aperta);

  return (
    <div className="space-y-3">
      <header className="relative overflow-hidden rounded-xl bg-eic-navy-deep text-white">
        <HeroAurora />
        <div className="relative z-10 flex flex-wrap items-center gap-x-7 gap-y-3 px-3 py-3 sm:px-5 sm:py-4">
          <div className="flex items-center gap-3 max-md:sr-only">
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber"><Library className="h-5 w-5" /></span>
            <h1 className="text-lg font-semibold">Prezzari regionali</h1>
          </div>
          <dl className="flex items-baseline gap-x-7 max-sm:w-full max-sm:justify-between max-sm:gap-x-2 md:border-l md:border-white/15 md:pl-7">
            {[
              { l: "Zone coperte", v: `${regioni.filter((r) => r.anno !== null).length} su ${regioni.length}` },
              { l: `Valide nel ${annoCorrente}`, v: regioni.filter((r) => !daFare(r)).length },
              { l: "Prezzari pubblicati", v: tutte.reduce((n, r) => n + r.inUso.length + r.precedenti.length, 0) },
            ].map((k) => (
              <div key={k.l}>
                <dt className="whitespace-nowrap text-[11px] leading-tight text-blue-50/75 sm:text-xs">{k.l}</dt>
                <dd className="mt-0.5 text-base font-semibold leading-tight tabular-nums sm:text-lg">{pronto ? k.v : "—"}</dd>
              </div>
            ))}
          </dl>
          {/* Da telefono si consulta: i file si caricano dal computer. */}
          <Button size="sm" onClick={() => setAggiungi("")} className="ml-auto gap-1.5 max-md:hidden"><Plus className="h-4 w-4" /> Aggiungi prezzario</Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 max-sm:w-full">
          {([["tutte", "Tutte", tutte.length], ["da_fare", "Da controllare", tutte.filter(daFare).length], ["bozze", "Con bozze", conBozze]] as const).map(([v, etichetta, n]) => (
            <button key={v} type="button" aria-pressed={filtro === v} onClick={() => setFiltro(v)}
              className={`h-8 whitespace-nowrap rounded-full border px-3 text-sm transition-colors max-sm:flex-1 max-sm:px-1 ${filtro === v ? "border-primary/40 bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}>
              {etichetta} <span className="tabular-nums opacity-70">{pronto ? n : ""}</span>
            </button>
          ))}
        </div>
        <div className="relative max-sm:w-full sm:ml-auto sm:w-60">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca regione o provincia" aria-label="Cerca regione o provincia" className="h-8 pl-8" />
        </div>
      </div>

      {isLoading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carico i prezzari…</p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>I prezzari non si sono caricati: {error instanceof Error ? error.message : "errore sconosciuto"}</AlertDescription>
        </Alert>
      ) : (
        <>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {righe.map((r) => <Riga key={r.regione} r={r} onApri={() => setAperta(r.regione)} />)}
            {righe.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">{filtro === "da_fare" && !testo ? "Niente da controllare." : "Nessuna regione con questi filtri."}</li>}
          </ul>
          {righeAltre.length > 0 && (
            <section>
              <h2 className="mb-1.5 mt-5 text-sm font-semibold">Altri prezzari</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {righeAltre.map((r) => <Riga key={r.regione} r={r} onApri={() => setAperta(r.regione)} />)}
              </ul>
            </section>
          )}
        </>
      )}

      <details className="rounded-xl border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Altre fonti ufficiali, oltre alle regioni <span className="font-normal text-muted-foreground">{riferimentiEsterni.length}</span></summary>
        <ul className="mt-2 divide-y">
          {riferimentiEsterni.map(([nome, url, nota]) => (
            <li key={url} className="py-2">
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">{nome} <ExternalLink className="h-3 w-3" /></a>
              <p className="text-muted-foreground">{nota}</p>
            </li>
          ))}
        </ul>
      </details>

      {rigaAperta && (
        <SchedaRegione
          key={rigaAperta.regione}
          riga={rigaAperta}
          inCorso={statoMutation.isPending ? statoMutation.variables?.id ?? null : null}
          onChiudi={() => setAperta(null)}
          onAggiungi={() => { setAperta(null); setAggiungi(rigaAperta.regione); }}
          onPubblica={(f) => statoMutation.mutate({ id: f.id, stato: "pubblicato" })}
          onArchivia={setArchiviaTarget}
        />
      )}
      {aggiungi !== null && <AggiungiPrezzarioDialog regione={aggiungi || undefined} onChiudi={() => setAggiungi(null)} />}

      <AlertDialog open={!!archiviaTarget} onOpenChange={(open) => { if (!open) setArchiviaTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archiviare «{archiviaTarget?.nome}»?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>Nessuna azienda</strong> potrà più consultarlo. Le voci già copiate nei loro listini restano. Puoi ripubblicarlo quando vuoi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (archiviaTarget) statoMutation.mutate({ id: archiviaTarget.id, stato: "archiviato" });
                setArchiviaTarget(null);
              }}
            >
              Archivia per tutte
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

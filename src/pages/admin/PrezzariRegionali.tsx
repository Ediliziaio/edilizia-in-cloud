/**
 * Prezzari regionali — libreria centrale, condivisa con tutte le aziende.
 *
 * Una riga per regione: quale edizione è in uso, se è di quest'anno, cosa manca.
 * Il dettaglio (voci, pubblica, archivia) sta nella scheda della regione; il
 * caricamento di un file, che si fa di rado, in `AggiungiPrezzarioDialog`.
 */
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronRight, ExternalLink, Library, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { AggiungiPrezzarioDialog } from "@/components/admin/prezzari/AggiungiPrezzarioDialog";
import { SchedaRegione } from "@/components/admin/prezzari/SchedaRegione";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { supabase } from "@/integrations/supabase/client";
import { prezzariPerRegione, type RigaRegione, type StatoEdizione } from "@/lib/prezzario/perRegione";
import { riferimentiEsterni } from "@/lib/prezzario/puc";
import { usePrezzarioFontiAdmin } from "@/lib/prezzario/queries";
import type { PrezzarioFonte, StatoFonte } from "@/lib/prezzario/tipi";

// prezzario_* non rigenerato nei tipi Supabase → client non tipizzato (come queries.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

const STATO: Record<StatoEdizione, { testo: string; tono: TonoNumero }> = {
  manca: { testo: "Manca", tono: "attenzione" },
  bozza: { testo: "Bozza", tono: "spento" },
  da_controllare: { testo: "Da controllare", tono: "attenzione" },
  prorogata: { testo: "Prorogata", tono: "neutro" },
  aggiornata: { testo: "Aggiornata", tono: "buono" },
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

function Elenco({ righe, vuoto, telefono, onApri }: { righe: RigaRegione[]; vuoto?: string; telefono: boolean; onApri: (regione: string) => void }) {
  const stato = (r: RigaRegione) => <Stato tono={STATO[r.stato].tono}>{STATO[r.stato].testo}</Stato>;
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        {righe.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{vuoto}</p> : telefono ? (
          <ul className="divide-y">
            {righe.map((r) => (
              <li key={r.regione}>
                <button type="button" onClick={() => onApri(r.regione)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{r.regione}</span>
                    <span className="block truncate text-xs text-muted-foreground">{descrizione(r)}</span>
                  </span>
                  {stato(r)}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Zona</TableHead>
                <TableHead className="text-right">Anno</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead>Prezzario</TableHead>
                <TableHead className="text-right">Bozze</TableHead>
                <TableHead className="text-right">Edizioni precedenti</TableHead>
                <TableHead><span className="sr-only">Apri</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {righe.map((r) => (
                <TableRow key={r.regione} className="cursor-pointer whitespace-nowrap" onClick={() => onApri(r.regione)}>
                  <TableCell><button type="button" className="font-medium underline-offset-2 hover:underline">{r.regione}</button></TableCell>
                  <TableCell className="text-right tabular-nums">{r.anno ?? (r.stato === "bozza" ? r.bozze[0].anno : "—")}</TableCell>
                  <TableCell>{stato(r)}</TableCell>
                  <TableCell className="max-w-96 truncate" title={descrizione(r)}>{descrizione(r)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.bozze.length || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.precedenti.length || "—"}</TableCell>
                  <TableCell className="w-10"><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function PrezzariRegionali() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const telefono = useIsMobile();
  const { data: fonti, isLoading, error } = usePrezzarioFontiAdmin();
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const [cerca, setCerca] = useState("");
  const confirm = useConfirm();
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
    <PaginaAzienda titolo="Prezzari regionali" icona={Library}
      // Da telefono si consulta: i file si caricano dal computer.
      nuovo={telefono ? undefined : { etichetta: "Aggiungi prezzario", onClick: () => setAggiungi("") }}>
      <NumeriPagina titolo="Copertura" inAttesa={isLoading} numeri={[
        { nome: "Zone coperte", valore: pronto ? `${regioni.filter((r) => r.anno !== null).length} su ${regioni.length}` : "—" },
        { nome: `Valide nel ${annoCorrente}`, valore: pronto ? regioni.filter((r) => !daFare(r)).length : "—" },
        { nome: "Prezzari pubblicati", valore: pronto ? tutte.reduce((n, r) => n + r.inUso.length + r.precedenti.length, 0) : "—" },
      ]} />

      <BarraElenco label="Cerca e filtra i prezzari">
        <CampoRicerca etichetta="Cerca regione o provincia" placeholder="Cerca regione o provincia" valore={cerca} onCambia={setCerca} />
        <Select value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
          <SelectTrigger aria-label="Stato dei prezzari" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            {([["tutte", "Tutte le zone", tutte.length], ["da_fare", "Da controllare", tutte.filter(daFare).length], ["bozze", "Con bozze", conBozze]] as const)
              .map(([v, etichetta, n]) => <SelectItem key={v} value={v}>{etichetta}{pronto && ` (${n})`}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {isLoading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carico i prezzari…</p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>I prezzari non si sono caricati: {error instanceof Error ? error.message : "errore sconosciuto"}</AlertDescription>
        </Alert>
      ) : (
        <>
          <Elenco righe={righe} telefono={telefono} onApri={setAperta} vuoto={filtro === "da_fare" && !testo ? "Niente da controllare." : "Nessuna regione con questi filtri."} />
          {righeAltre.length > 0 && (
            <section className="space-y-1.5">
              <h2 className="text-sm font-semibold">Altri prezzari</h2>
              <Elenco righe={righeAltre} telefono={telefono} onApri={setAperta} />
            </section>
          )}
        </>
      )}

      <details className="rounded-xl border bg-card px-3 py-2.5 text-sm">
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
          onPubblica={async (f) => {
            if (await confirm({ title: `Pubblicare «${f.nome}»?`, description: "Tutte le aziende potranno consultarlo e copiarne le voci nei loro listini.", confirmLabel: "Pubblica per tutte" })) statoMutation.mutate({ id: f.id, stato: "pubblicato" });
          }}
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
    </PaginaAzienda>
  );
}

/**
 * «Tutto, ma proprio tutto»: l'archivio completo dell'azienda, preparato dal server.
 *
 * Si preme e si può chiudere la pagina: il lavoro va avanti e un avviso dice quando è
 * pronto. Lo stato si legge ogni volta dalla edge function `esporta-tutto`, che
 * ricontrolla che chi chiede sia amministratore; i collegamenti ai file durano 10 minuti.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, FileArchive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ArchivioServer {
  id: string;
  stato: "in_corso" | "pronta" | "errore" | "annullata" | "scaduta";
  creata_il: string;
  scade_il: string | null;
  fase: "dati" | "file" | "fine";
  elenchi: number;
  elenchi_fatti: number;
  righe: number;
  elenchi_incompleti: number;
  file_attesi: number | null;
  file_fatti: number;
  parti: Array<{ nome: string; byte: number; tipo: "dati" | "file" | "indice" }>;
  mancanti: Array<{ file: string; motivo: string }>;
  mancanti_totali: number;
}

const SENZA_RISPOSTA = "Il servizio che prepara l'archivio non risponde. Riprova fra poco.";

async function chiedi<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("esporta-tutto", { body: corpo });
  if (error) {
    // Senza una risposta della funzione il testo sarebbe in inglese e tecnico.
    const risposta = (error as { context?: { status?: number } }).context?.status;
    throw new Error(risposta ? await edgeErrorMessage(error, SENZA_RISPOSTA) : SENZA_RISPOSTA);
  }
  return data as T;
}

const numero = (n: number) => n.toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions);
const peso = (b: number) => `${numero(Math.max(1, Math.round(b / 1_000_000)))} MB`;

export default function ArchivioCompleto({ companyId }: { companyId: string }) {
  const tr = useT();
  const coda = useQueryClient();
  const conferma = useConfirm();
  const chiave = ["esporta-tutto", companyId];
  const [scarico, setScarico] = useState<number | null>(null);
  const [presi, setPresi] = useState<string[]>([]);

  const stato = useQuery({
    queryKey: chiave,
    queryFn: async () => (await chiedi<{ esportazione: ArchivioServer | null }>({ azione: "stato", azienda: companyId })).esportazione,
    refetchInterval: (q) => (q.state.data?.stato === "in_corso" ? 5_000 : false),
    retry: false,
  });
  const azione = useMutation({
    retry: false,
    mutationFn: async (comando: { azione: "avvia_verificata"; id: string | null } | { azione: "annulla_verificata"; id: string }) =>
      (await chiedi<{ esportazione: ArchivioServer | null }>({ ...comando, azienda: companyId })).esportazione,
    onSuccess: async (nuovo) => {
      // Una risposta tardiva del controllo periodico non deve riaprire la vecchia vista.
      await coda.cancelQueries({ queryKey: chiave, exact: true });
      setPresi([]);
      coda.setQueryData(chiave, nuovo);
    },
    onError: async (e) => {
      toast.error(tr((e as Error).message));
      await stato.refetch();
    },
  });

  const a = stato.isSuccess ? stato.data : null;
  const pronta = a?.stato === "pronta";
  const inCorso = a?.stato === "in_corso";

  const scarica = async (quali: number[]) => {
    if (!a) return;
    try {
      for (const i of quali) {
        setScarico(i);
        const { url } = await chiedi<{ url: string }>({ azione: "link", azienda: companyId, id: a.id, parte: i });
        const link = document.createElement("a");
        link.href = url;
        link.download = a.parti[i].nome;
        link.click();
        setPresi((p) => [...p, `${a.id}-${i}`]);
        // Il browser scarta i download partiti nello stesso istante.
        if (quali.length > 1) await new Promise((r) => setTimeout(r, 1500));
      }
    } catch (e) {
      toast.error(tr((e as Error).message));
    } finally {
      setScarico(null);
    }
  };

  // I dati valgono i primi 20 punti, i file il resto: sono loro a prendere tempo.
  const avanzamento = !a ? 0
    : a.fase === "dati" ? (a.elenchi ? (a.elenchi_fatti / a.elenchi) * 20 : 0)
      : a.fase === "file" ? 20 + (a.file_attesi ? Math.min(1, a.file_fatti / a.file_attesi) * 78 : 0) : 99;

  const prepara = async () => {
    // È questa la copia che la persona sta confermando, anche se cambia lo stato.
    const atteso = pronta ? a.id : null;
    if (pronta && !(await conferma({
      title: tr("Sostituire l'archivio pronto?"),
      description: tr("Quando parte la nuova preparazione, la copia attuale non è più scaricabile da questa pagina. Il nuovo archivio può richiedere diversi minuti."),
      confirmLabel: tr("Sostituisci"), variant: "destructive",
    }))) return;
    azione.mutate({ azione: "avvia_verificata", id: atteso });
  };

  const avvia = (testo: string, variante: "default" | "outline" = "default") => (
    <Button variant={variante} onClick={() => void prepara()} disabled={azione.isPending || scarico !== null} className="gap-2">
      {azione.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileArchive className="h-4 w-4" aria-hidden="true" />}
      {testo}
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-sm">
        <p>{tr("Tutti gli elenchi in CSV, più foto, PDF e allegati in cartelle: per commessa quelli dei cantieri, per argomento gli altri.")}</p>
        <p className="text-muted-foreground">{tr("Non ci sono password e codici dei servizi collegati, caselle email e chat personali, WhatsApp collegato dal computer.")}</p>
        <p className="text-muted-foreground">{tr("La richiesta resta nel registro e gli altri amministratori ricevono un avviso.")}</p>
      </div>

      {stato.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={tr("Caricamento…")} />}
      {stato.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />{tr((stato.error as Error).message)}</span>
          <Button variant="outline" size="sm" onClick={() => stato.refetch()} disabled={stato.isFetching}>{tr("Riprova")}</Button>
        </div>
      )}

      {stato.isSuccess && !inCorso && !pronta && (
        <div className="space-y-3">
          {a?.stato === "errore" && <p role="alert" className="text-sm text-destructive">{tr("L'ultima preparazione si è fermata. Puoi farla ripartire.")}</p>}
          {a?.stato === "scaduta" && <p className="text-sm text-muted-foreground">{tr("L'archivio precedente è scaduto.")}</p>}
          {avvia(tr("Prepara l'archivio completo"))}
        </div>
      )}

      {inCorso && a && (
        <div className="space-y-2">
          <Progress value={avanzamento} className="h-2 bg-muted-foreground/15" aria-label={tr("Avanzamento dell'esportazione")} />
          <p role="status" className="text-sm">
            {a.fase === "dati" ? tr("Raccolgo i dati: {n} elenchi su {tot}", { n: numero(a.elenchi_fatti), tot: numero(a.elenchi) })
              : a.fase === "file" && a.file_attesi !== null ? tr("Raccolgo i file: {n} su {tot}", { n: numero(a.file_fatti), tot: numero(a.file_attesi) })
                : tr("Preparo l'archivio…")}
          </p>
          <p className="text-sm text-muted-foreground">{tr("Puoi chiudere la pagina: ricevi un avviso quando è pronto.")}</p>
          <Button variant="outline" size="sm" onClick={() => azione.mutate({ azione: "annulla_verificata", id: a.id })} disabled={azione.isPending}>{tr("Ferma")}</Button>
        </div>
      )}

      {pronta && a && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-sm">
            {a.mancanti_totali + a.elenchi_incompleti === 0
              ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />}
            <span>
              {tr("Archivio del {data}: {righe} righe e {file} file. Si può scaricare fino al {scade}.", {
                data: new Date(a.creata_il).toLocaleDateString("it-IT"), righe: numero(a.righe), file: numero(a.file_fatti),
                scade: a.scade_il ? new Date(a.scade_il).toLocaleDateString("it-IT") : "",
              })}
            </span>
          </p>
          {a.elenchi_incompleti > 0 && <p className="text-sm">{tr("Elenchi incompleti: {n}. Quali sono è scritto in Leggimi.zip.", { n: numero(a.elenchi_incompleti) })}</p>}
          {a.mancanti_totali > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer">
                {tr("Segnalazioni sugli allegati mancanti: {n}", { n: numero(a.mancanti_totali) })}
                {a.file_attesi !== null && (
                  <span className="block">{tr("File inclusi: {file} su {attesi} attesi.", { file: numero(a.file_fatti), attesi: numero(a.file_attesi) })}</span>
                )}
              </summary>
              <p className="mt-1">{tr("Una segnalazione può riguardare più file.")}</p>
              {a.mancanti.length < a.mancanti_totali && (
                <p>{tr("Qui trovi solo i dettagli delle prime {n} segnalazioni.", { n: numero(a.mancanti.length) })}</p>
              )}
              <ul className="mt-1 max-h-48 overflow-auto text-xs text-muted-foreground">
                {a.mancanti.map((m) => <li key={m.file} className="break-all py-0.5">{m.file} — {m.motivo}</li>)}
              </ul>
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => scarica(a.parti.map((_, i) => i))} disabled={scarico !== null} className="gap-2">
              <Download className="h-4 w-4" aria-hidden="true" />
              {tr("Scarica tutto ({n} zip, {peso})", { n: a.parti.length, peso: peso(a.parti.reduce((s, p) => s + p.byte, 0)) })}
            </Button>
            {avvia(tr("Preparane uno nuovo"), "outline")}
          </div>
          <p className="text-xs text-muted-foreground">{tr("Se il browser chiede di scaricare più file, consentilo. Contengono dati personali: conservali in un posto protetto.")}</p>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {a.parti.map((p, i) => (
              <li key={p.nome} className="flex items-center gap-3 border-b py-0.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{p.nome}</span>
                {presi.includes(`${a.id}-${i}`) && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label={tr("Scaricato")} />}
                <span className="shrink-0 tabular-nums text-muted-foreground">{peso(p.byte)}</span>
                <Button variant="ghost" size="sm" onClick={() => scarica([i])} disabled={scarico !== null} aria-label={tr("Scarica {nome}", { nome: p.nome })}>
                  {scarico === i ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

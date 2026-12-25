import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserPlus, Loader2 } from "lucide-react";
import { arruolaPagine, azzeraCursore, chiaveArruolamento, cursoreArruolamento, motiviEsclusi, type Report } from "./enrollPages";

/**
 * Arruola una LISTA (tag o lista automatica) in una sequenza, scegliendo la
 * sequenza dal menu. È l'entry-point lista→flusso (l'inverso di
 * OutreachEnrollDialog, che parte dalla sequenza), con le stesse regole: a
 * ondate, con gli indirizzi generici dentro (il titolare scrive anche a info@).
 */

const ONDATA = 150;
const MAX = 5000;
const STATO: Record<string, string> = { draft: "Bozza", active: "Attiva", paused: "In pausa" };
const fmt = (n: number) => n.toLocaleString("it-IT");

export type ListaDaArruolare = { nome: string; tag: string } | { nome: string; listId: string };

export function OutreachEnrollListDialog({ companyId, lista, count, contactable, etichetta, disabilitato }: {
  companyId: string; lista: ListaDaArruolare; count: number; contactable?: number;
  /** Bottone pieno con questa scritta (Lead Scraper), al posto del piccolo «Arruola» delle liste. */
  etichetta?: string;
  disabilitato?: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [sequenceId, setSequenceId] = useState("");
  const [quanti, setQuanti] = useState(String(ONDATA));
  const [includiRole, setIncludiRole] = useState(true);
  const [busy, setBusy] = useState(false);
  const [avanzamento, setAvanzamento] = useState<Report | null>(null);
  const [esito, setEsito] = useState<Report | null>(null);

  const criteri = {
    sequence_id: sequenceId,
    ...("tag" in lista ? { tag: lista.tag } : { list_id: lista.listId }),
    includi_role: includiRole,
  };
  const chiave = chiaveArruolamento(companyId, criteri);
  const riprendi = !!sequenceId && !!cursoreArruolamento(chiave);
  const n = Math.floor(Number(quanti));
  const quantiValido = Number.isFinite(n) && n > 0 && n <= MAX;

  const seqs = useQuery({
    queryKey: ["enroll-list-seqs", companyId],
    enabled: open,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("outreach_sequences")
        .select("id,name,status,brand_id").eq("company_id", companyId).neq("status", "archived").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const scelta = seqs.data?.find((s) => s.id === sequenceId);

  async function enroll() {
    setBusy(true);
    setEsito(null);
    setAvanzamento(null);
    try {
      const report = await arruolaPagine(criteri, { chiave, quanti: n, onProgress: setAvanzamento });
      setEsito(report);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Errore durante l'iscrizione");
    } finally {
      setBusy(false);
      // Anche dopo un errore: le pagine precedenti possono aver già iscritto qualcuno.
      for (const k of ["outreach-sequences", "outreach-seq-stats", "outreach-queue-status", "outreach-count", "enroll-lista-stato"]) {
        void qc.invalidateQueries({ queryKey: [k] });
      }
    }
  }

  const motivi = esito ? motiviEsclusi(esito) : [];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) setOpen(v); }}>
      <DialogTrigger asChild>
        {etichetta ? (
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={disabilitato} title={`Arruola la lista "${lista.nome}" in una sequenza dell'Outreach`}>
            <UserPlus aria-hidden="true" /> {etichetta}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className="h-8 shrink-0 gap-1 px-2 text-xs" title={`Arruola la lista "${lista.nome}" in una sequenza`} aria-label={`Arruola la lista ${lista.nome}`}>
            <UserPlus className="h-3.5 w-3.5" /> <span className="max-sm:sr-only">Arruola</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Arruola «{lista.nome}»</DialogTitle>
          <DialogDescription>
            {fmt(count)} contatti{typeof contactable === "number" && <>, {fmt(contactable)} con un'email utilizzabile</>}.
            {" "}Saltati da soli: disiscritti, blocklist, PEC, già clienti e chi è impegnato con un altro brand.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Sequenza</Label>
            <Select value={sequenceId} onValueChange={(id) => { setSequenceId(id); setEsito(null); }} disabled={busy}>
              <SelectTrigger className="h-9" aria-label="Sequenza"><SelectValue placeholder={seqs.isLoading ? "Carico…" : "Scegli una sequenza"} /></SelectTrigger>
              <SelectContent>
                {(seqs.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={!s.brand_id}>
                    {s.name} · {s.brand_id ? STATO[s.status] ?? s.status : "senza brand"}
                  </SelectItem>
                ))}
                {seqs.data?.length === 0 && <SelectItem value="__none__" disabled>Nessuna sequenza: creane una nella scheda Sequenze</SelectItem>}
              </SelectContent>
            </Select>
            {seqs.isError && <p role="alert" className="text-sm text-destructive">Sequenze indisponibili. <button type="button" className="underline" onClick={() => void seqs.refetch()}>Riprova</button></p>}
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="quanti-lista">Quanti iscrivere adesso</Label>
              <Input id="quanti-lista" type="number" min={1} max={MAX} value={quanti} disabled={busy} aria-invalid={!quantiValido}
                onChange={(e) => setQuanti(e.target.value)} className="h-9 w-32" />
            </div>
            <label className="flex min-h-9 items-center gap-2 text-xs">
              <input type="checkbox" checked={includiRole} disabled={busy} onChange={(e) => { setIncludiRole(e.target.checked); setEsito(null); }} className="accent-primary" />
              Anche indirizzi generici (info@…)
            </label>
          </div>
          {scelta && <p className={scelta.status === "active" ? "text-xs font-medium text-orange-700 dark:text-orange-400" : "text-xs text-muted-foreground"}>
            {scelta.status === "active"
              ? "La sequenza è attiva: gli iscritti entrano subito in coda di invio."
              : "Gli iscritti aspetteranno la conferma di avvio dalla scheda Sequenze."}
          </p>}
          {riprendi && !busy && <p className="text-xs text-muted-foreground">
            Si riparte da dove eri rimasto.{" "}
            <button type="button" className="text-primary underline" onClick={() => { azzeraCursore(chiave); setEsito(null); setAvanzamento(null); }}>Ricomincia dall'inizio</button>
          </p>}
          {busy && <p role="status" className="text-sm text-muted-foreground">
            {avanzamento ? `${fmt(avanzamento.enrolled)} iscritti, ${fmt(avanzamento.valutati)} esaminati…` : "Esamino i primi contatti…"}
          </p>}
          {esito && <div role="status" className="rounded-md border p-3 text-sm">
            <p className="font-medium">{fmt(esito.enrolled)} iscritti · {fmt(esito.valutati - esito.enrolled)} esclusi</p>
            {motivi.length > 0 && <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
              {motivi.map((m) => <li key={m.testo} className="flex justify-between gap-3"><span>{m.testo}</span><span className="tabular-nums">{fmt(m.n)}</span></li>)}
            </ul>}
            <p className="mt-1.5 text-xs text-muted-foreground">
              {esito.altri ? "Restano contatti da esaminare: puoi continuare." : "Hai esaminato tutta la lista."}
            </p>
          </div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Chiudi</Button>
          <Button onClick={enroll} disabled={busy || !scelta || !quantiValido} className="gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {riprendi ? "Continua" : "Iscrivi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

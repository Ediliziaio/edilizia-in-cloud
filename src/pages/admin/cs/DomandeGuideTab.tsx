/** Che cosa chiedono le aziende alle guide: da qui si decide quali guide scrivere o correggere. */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, FileQuestion, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { caricaArchivio } from "@/lib/guide/archivio";
import { normalizza } from "@/lib/guide/ricerca";
import { cn } from "@/lib/utils";

interface Domanda {
  chiave: string; domanda: string; volte: number; aziende: string[]; ultima: string; esito: string;
  guide: string[]; aperta: string | null; senza: number; utili: number; non_utili: number; da_sistemare: boolean; sistemata_il: string | null;
}
interface Dati { totale: number; senza: number; non_utili: number; da_sistemare: number; aziende: { id: string; nome: string; volte: number }[]; domande: Domanda[] }
type Vista = "sistemare" | "tutte" | "sistemate";

const PERIODI = [["7", "Ultimi 7 giorni"], ["30", "Ultimi 30 giorni"], ["90", "Ultimi 3 mesi"], ["366", "Ultimo anno"]] as const;
const giorno = (d: string) => new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "Europe/Rome" });

/** Com'è andata, a parole. */
function comeAndata(d: Domanda): { testo: string; tono: TonoNumero } {
  if (d.non_utili > 0) return { testo: "La guida non è bastata", tono: "critico" };
  if (d.utili > 0) return { testo: "Risolta con la guida", tono: "buono" };
  if (d.aperta) return { testo: "Guida aperta", tono: "neutro" };
  if (d.esito === "nessuna") return { testo: "Nessuna guida trovata", tono: "critico" };
  if (d.esito === "chiarire") return { testo: "Domanda da precisare", tono: "attenzione" };
  if (d.esito === "vietata") return { testo: "Pagina non permessa", tono: "spento" };
  if (d.esito === "trovata") return { testo: "Guida mostrata", tono: "neutro" };
  return { testo: "Guide proposte, nessuna aperta", tono: "attenzione" };
}

export default function DomandeGuideTab() {
  const [giorni, setGiorni] = useState("30");
  const [azienda, setAzienda] = useState("tutte");
  const [vista, setVista] = useState<Vista>("sistemare");
  const [cerca, setCerca] = useState("");
  const client = useQueryClient();
  const elenco = useQuery({
    queryKey: ["admin-guide-domande", giorni, azienda],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_guide_domande", { p_giorni: Number(giorni), p_azienda: azienda === "tutte" ? undefined : azienda });
      if (error) throw error;
      return data as unknown as Dati;
    },
  });
  const archivio = useQuery({ queryKey: ["guide-archivio-titoli"], queryFn: async () => new Map((await caricaArchivio()).guide.map(g => [g.id, g.titolo])), staleTime: Infinity });
  // Tutte le aziende del periodo, anche quando se ne guarda una sola.
  const tutte = useQuery({
    queryKey: ["admin-guide-domande", giorni, "tutte"], enabled: azienda !== "tutte",
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_guide_domande", { p_giorni: Number(giorni) });
      if (error) throw error;
      return data as unknown as Dati;
    },
  });
  const sistema = useMutation({
    mutationFn: async ({ chiave, sistemata }: { chiave: string; sistemata: boolean }) => {
      const { error } = await supabase.rpc("admin_guida_domanda_sistemata", { p_chiave: chiave, p_sistemata: sistemata });
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin-guide-domande"] }),
    onError: () => toast.error("Non sono riuscito a salvare. Riprova."),
  });

  const dati = elenco.data;
  const titolo = (id: string) => archivio.data?.get(id) ?? id;
  const righe = useMemo(() => {
    const testo = normalizza(cerca);
    return (dati?.domande ?? []).filter(d => (vista === "tutte" || (vista === "sistemare" ? d.da_sistemare : !!d.sistemata_il && !d.da_sistemare))
      && (!testo || normalizza(d.domanda + " " + d.aziende.join(" ")).includes(testo)));
  }, [dati, vista, cerca]);

  const copia = () => { void navigator.clipboard.writeText(righe.map(d => `- ${d.domanda} (${d.volte === 1 ? "1 volta" : `${d.volte} volte`}, ${comeAndata(d).testo.toLowerCase()}${d.guide.length ? `; proposte: ${d.guide.map(titolo).join(" / ")}` : ""})`).join("\n"))
    .then(() => toast.success("Elenco copiato"), () => toast.error("Non sono riuscito a copiare")); };
  const punti = (dati?.domande ?? []).flatMap(d => {
    const passo = /^Passaggio poco chiaro (\d+) · guida (.+)$/.exec(d.domanda);
    return passo && passo[2] === d.aperta && !d.sistemata_il
      ? [{ guida: passo[2], passo: passo[1], volte: d.volte, chiave: d.chiave }] : [];
  }).sort((a,b) => b.volte-a.volte);
  const scarica = () => scaricaCsv("domande-alle-guide", costruisciCsv(righe, [
    { label: "Domanda", valore: d => d.domanda }, { label: "Volte", valore: d => d.volte }, { label: "Aziende", valore: d => d.aziende.join(", ") },
    { label: "Com’è andata", valore: d => comeAndata(d).testo }, { label: "Guida aperta", valore: d => d.aperta ? titolo(d.aperta) : "" },
    { label: "Guide proposte", valore: d => d.guide.map(titolo).join(" / ") }, { label: "Ultima volta", valore: d => giorno(d.ultima) },
  ]));

  return (
    <>
      <NumeriPagina titolo="Domande" icona={FileQuestion} inAttesa={elenco.isLoading} errore={elenco.isError} numeri={[
        { nome: "Domande", valore: dati?.totale ?? "—", spiega: "Domande scritte nella ricerca delle guide nel periodo" },
        { nome: "Aziende", valore: azienda === "tutte" ? dati?.aziende.length ?? "—" : dati ? 1 : "—", spiega: "Aziende che hanno cercato" },
        { nome: "Senza guida", valore: dati?.senza ?? "—", tono: dati?.senza ? "critico" : "neutro", spiega: "Non è uscita nessuna guida adatta" },
        { nome: "Guida non utile", valore: dati?.non_utili ?? "—", tono: dati?.non_utili ? "attenzione" : "neutro", spiega: "Hanno risposto No a «Sei riuscito a completare l’operazione?»" },
        { nome: "Da sistemare", valore: dati?.da_sistemare ?? "—", tono: dati?.da_sistemare ? "attenzione" : "neutro", spiega: "Domande diverse rimaste senza una risposta chiara", onClick: () => setVista("sistemare"), attivo: vista === "sistemare" },
      ]} />

      {punti.length > 0 && <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer font-semibold">Passaggi poco chiari ({punti.length})</summary>
        <ol className="mt-2 divide-y">{punti.map(p=><li className="py-2" key={p.chiave}>
          <strong>{titolo(p.guida)}</strong> · Passo {p.passo} · Segnalazioni {p.volte}
        </li>)}</ol>
      </details>}
      <BarraElenco label="Filtri delle domande" classeFiltri="max-sm:flex-wrap" destra={<VisteElenco<Vista> label="Quali domande" valore={vista} onCambia={setVista} viste={[
        { id: "sistemare", nome: "Da sistemare" }, { id: "tutte", nome: "Tutte" }, { id: "sistemate", nome: "Sistemate" },
      ]} />}>
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
          <Search aria-hidden className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-8 pl-8 text-xs" placeholder="Cerca una domanda" aria-label="Cerca una domanda" value={cerca} onChange={e => setCerca(e.target.value)} />
        </div>
        <Select value={giorni} onValueChange={setGiorni}>
          <SelectTrigger className="h-8 w-40 text-xs max-sm:w-auto max-sm:flex-1" aria-label="Periodo"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODI.map(([v, nome]) => <SelectItem key={v} value={v}>{nome}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={azienda} onValueChange={setAzienda}>
          <SelectTrigger className="h-8 w-48 text-xs max-sm:w-auto max-sm:flex-1" aria-label="Azienda"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">Tutte le aziende</SelectItem>
            {(azienda === "tutte" ? dati : tutte.data ?? dati)?.aziende.map(a => <SelectItem key={a.id} value={a.id}>{a.nome} ({a.volte})</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {elenco.isError && <Avviso critico azioni={<Button size="sm" variant="outline" onClick={() => void elenco.refetch()}>Riprova</Button>}>Non riesco a leggere le domande.</Avviso>}

      {!elenco.isError && <Riquadro pieno icona={FileQuestion} titolo={vista === "sistemare" ? "Guide da scrivere o correggere" : vista === "sistemate" ? "Domande sistemate" : "Tutte le domande"}
        nota="Le più ripetute per prime. Una domanda sistemata torna qui se qualcuno la rifà e non trova risposta."
        azioni={righe.length > 0 && <>
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={copia}><Copy aria-hidden className="size-3.5" />Copia elenco</Button>
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={scarica}><Download aria-hidden className="size-3.5" />Scarica CSV</Button>
        </>}>
        {righe.length === 0
          ? <p className="px-4 py-8 text-center text-sm text-muted-foreground" role="status">{elenco.isLoading ? "Caricamento…" : cerca ? "Nessuna domanda con queste parole." : vista === "sistemare" ? "Niente da sistemare in questo periodo." : "Nessuna domanda in questo periodo."}</p>
          : <ElencoTabella nome="Domande alle guide" righe={righe} chiave={d => d.chiave}
            colonne={[
              { titolo: "Domanda", cella: d => d.domanda, classe: "max-w-md whitespace-normal font-medium" },
              { titolo: "Volte", cella: d => d.volte, numero: true },
              { titolo: "Com’è andata", cella: d => { const { testo, tono } = comeAndata(d); return <Stato tono={tono}>{testo}</Stato>; }, telefono: "intera" },
              { titolo: "Aziende", cella: d => d.aziende.join(", "), classe: "max-w-48 truncate", suggerimento: d => d.aziende.join(", ") },
              { titolo: "Ultima volta", cella: d => giorno(d.ultima), soloLargo: true },
            ]}
            dettaglio={d => (d.aperta || d.guide.length > 0) && (
              <div className="space-y-1 px-3 py-2 text-xs">
                {d.aperta && <p><span className="text-muted-foreground">Guida aperta: </span>{titolo(d.aperta)}</p>}
                {d.guide.length > 0 && <><p className="text-muted-foreground">Guide proposte:</p><ol className="list-decimal space-y-0.5 pl-5">{d.guide.map(g => <li key={g}>{titolo(g)}</li>)}</ol></>}
              </div>
            )}
            comandi={d => d.sistemata_il && !d.da_sistemare
              ? <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" disabled={sistema.isPending} onClick={() => sistema.mutate({ chiave: d.chiave, sistemata: false })}><RotateCcw aria-hidden className="size-3.5" />Riapri</Button>
              : d.da_sistemare && <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={sistema.isPending} onClick={() => sistema.mutate({ chiave: d.chiave, sistemata: true })}><Check aria-hidden className="size-3.5" />Sistemata</Button>} />}
      </Riquadro>}
    </>
  );
}

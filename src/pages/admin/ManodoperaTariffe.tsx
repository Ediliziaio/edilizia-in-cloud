/**
 * Costo orario della manodopera edile, provincia per provincia (tabella condivisa
 * `manodopera_tariffa`): una riga per provincia con le quattro qualifiche. Solo costi ufficiali.
 */
import { useRef, useState, type ReactNode } from "react";
import { AlertCircle, Download, ExternalLink, FileSpreadsheet, HardHat, Loader2, Percent } from "lucide-react";
import { toast } from "sonner";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AdeguaDialog } from "@/components/admin/manodopera/AdeguaDialog";
import { SchedaManodopera } from "@/components/admin/manodopera/SchedaManodopera";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { formatCurrency } from "@/lib/formatters";
import { useManodoperaTariffe, useSalvaManodopera } from "@/lib/prezzario/manodopera";
import {
  anniDisponibili, conId, leggiCsv, manodoperaPerProvincia, mediaCosto, QUALIFICHE, scriviCsv, type RigaProvincia,
} from "@/lib/prezzario/manodoperaPerProvincia";

const TABELLE_MINISTERO = "https://www.lavoro.gov.it/temi-e-priorita/rapporti-di-lavoro-e-relazioni-industriali/focus-on/Analisi-economiche-costo-lavoro/Pagine/Settore-delle-imprese-edili-e-affini";
type Filtro = "tutte" | "incomplete";
type Ordine = "regione" | "costo";
const incompleta = (r: RigaProvincia) => QUALIFICHE.some((q) => r.costi[q.id] == null);

const Manca = () => <Stato tono="attenzione">Manca</Stato>;

export default function ManodoperaTariffe() {
  const { permissions } = useSuperAdminPermissions();
  const { data: tariffe = [], isLoading, error } = useManodoperaTariffe();
  const salva = useSalvaManodopera();
  const telefono = useIsMobile();
  const [annoScelto, setAnnoScelto] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const [ordine, setOrdine] = useState<Ordine>("regione");
  const [cerca, setCerca] = useState("");
  // null = chiusa; "" = nuova, con la provincia da scegliere.
  const [aperta, setAperta] = useState<string | null>(null);
  const [adeguaAperto, setAdeguaAperto] = useState(false);
  const [avvisi, setAvvisi] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  const anni = anniDisponibili(tariffe);
  const anno = annoScelto ?? anni[0] ?? new Date().getFullYear();
  const righe = manodoperaPerProvincia(tariffe, anno);

  // La route è già protetta da RequireSuperAdmin: qui lo stesso permesso delle altre pagine.
  if (!permissions.can_manage_companies) return <AccessDenied />;

  const province = righe.filter((r) => r.chiave === r.sigla);
  const coperte = province.filter((r) => r.tariffe.length > 0);
  const incomplete = righe.filter(incompleta).length;
  const testo = cerca.trim().toLocaleLowerCase("it");
  const visibili = righe.filter((r) =>
    (filtro === "tutte" || incompleta(r))
    && (!testo || `${r.nome} ${r.regione}`.toLocaleLowerCase("it").includes(testo) || r.sigla?.toLocaleLowerCase("it") === testo));
  const conCosti = visibili.filter((r) => r.tariffe.length > 0);
  const gruppi: [string, RigaProvincia[]][] = ordine === "costo"
    ? [["", [...visibili].sort((a, b) => (b.costi.specializzato ?? 0) - (a.costi.specializzato ?? 0))]]
    : [...new Set(visibili.map((r) => r.regione))].map((reg): [string, RigaProvincia[]] => [reg, visibili.filter((r) => r.regione === reg)]);
  const fonti = [...new Set(righe.map((r) => r.fonte).filter((f): f is string => !!f))];
  const media = (id: "comune" | "specializzato") => {
    const m = mediaCosto(righe, id);
    return m === null ? "—" : formatCurrency(m);
  };
  const pronto = !isLoading && !error;

  async function importa(f: File) {
    setAvvisi([]);
    const { righe: nuove, errori } = leggiCsv(await f.text());
    if (nuove.length === 0) {
      setAvvisi(errori.length ? errori : ["Il file non ha righe da importare."]);
      return;
    }
    const daScrivere = conId(nuove, tariffe);
    const note = nuove.length > daScrivere.length ? [`${nuove.length - daScrivere.length} righe ripetute nel file: vale l'ultima.`] : [];
    salva.mutate(daScrivere, {
      onSuccess: () => { setAvvisi([...errori, ...note]); toast.success(`${daScrivere.length} costi importati`); },
      onError: (e: Error) => toast.error("Import non riuscito: nessun costo è cambiato", { description: e.message }),
    });
  }

  function esporta() {
    const url = URL.createObjectURL(new Blob([scriviCsv(visibili.flatMap((r) => r.tariffe))], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `costo-manodopera-${anno}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const perCosto = ordine === "costo";
  const apri = (r: RigaProvincia, contenuto: ReactNode) => (
    <button type="button" onClick={() => setAperta(r.chiave)} className="flex w-full items-center gap-2 text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{contenuto}</button>
  );
  const costo = (r: RigaProvincia, id: (typeof QUALIFICHE)[number]["id"]) => (r.costi[id] == null ? "—" : formatCurrency(r.costi[id]!));

  return (
    <PaginaAzienda titolo="Costo manodopera" icona={HardHat}
      azioni={salva.isPending && <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> Salvo i costi…</span>}
      // Da telefono si consulta e si corregge una provincia: file e modifiche in blocco dal computer.
      altre={telefono ? undefined : [
        { etichetta: "Importa da CSV", icona: FileSpreadsheet, disabled: !pronto || salva.isPending, onSelect: () => file.current?.click() },
        { etichetta: "Esporta in CSV", icona: Download, disabled: !pronto || conCosti.length === 0, onSelect: esporta },
        { etichetta: "Adegua in percentuale", icona: Percent, disabled: !pronto || salva.isPending || conCosti.length === 0, onSelect: () => setAdeguaAperto(true) },
      ]}
      nuovo={telefono ? undefined : { etichetta: "Aggiungi costi", disabled: !pronto, onClick: () => setAperta("") }}>
      <input ref={file} type="file" accept=".csv,text/csv" aria-label="File CSV dei costi" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importa(f); }} />
      <NumeriPagina numeri={[
        { nome: "Province coperte", valore: pronto ? `${coperte.length} su ${province.length}` : "—" },
        { nome: "Da completare", valore: pronto ? incomplete : "—", tono: pronto && incomplete > 0 ? "attenzione" : undefined, spiega: "Province a cui manca almeno un costo", attivo: filtro === "incomplete", onClick: () => setFiltro(filtro === "incomplete" ? "tutte" : "incomplete") },
        { nome: "Media comune", valore: pronto ? media("comune") : "—" },
        { nome: "Media specializzato", valore: pronto ? media("specializzato") : "—" },
      ]} />

      <BarraElenco label="Cerca e filtra le province" classeFiltri={FILTRI_A_CAPO}>
        <CampoRicerca rigaIntera etichetta="Cerca provincia o regione" placeholder="Cerca provincia o regione" valore={cerca} onCambia={setCerca} />
        {anni.length > 1 && (
          <Select value={String(anno)} onValueChange={(v) => setAnnoScelto(Number(v))}>
            <SelectTrigger aria-label="Anno" className="h-8 w-24 shrink-0 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{anni.map((a) => <SelectItem key={a} value={String(a)}>{a}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <Select value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
          <SelectTrigger aria-label="Stato dei costi" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">Tutte le province</SelectItem>
            <SelectItem value="incomplete">Da completare{pronto ? ` (${incomplete})` : ""}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={ordine} onValueChange={(v) => setOrdine(v as Ordine)}>
          <SelectTrigger aria-label="Ordine" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="regione">Per regione</SelectItem>
            <SelectItem value="costo">Dal più caro</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      {avvisi.length > 0 && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle className="flex items-center justify-between gap-3">Da controllare nel file <button type="button" className="text-sm font-normal text-primary hover:underline" onClick={() => setAvvisi([])}>Chiudi</button></AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">{avvisi.slice(0, 10).map((a) => <li key={a}>{a}</li>)}</ul>
            {avvisi.length > 10 && <p>E altre {avvisi.length - 10}.</p>}
            <p className="mt-1">Colonne attese: regione, provincia, anno, qualifica, costo, fonte.</p>
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carico i costi…</p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>I costi non si sono caricati: {error.message}</AlertDescription>
        </Alert>
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {visibili.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{filtro === "incomplete" && !testo ? "Non manca nessun costo." : "Nessuna provincia trovata."}</p>
            ) : telefono ? (
              <>
                {/* Da telefono bastano i due estremi più usati; gli altri sono nel popup. */}
                <p aria-hidden="true" className="flex items-center gap-3 border-b bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground"><span className="flex-1">€/ora {anno}</span><span>Comune</span><span>Specializzato</span></p>
                {gruppi.map(([regione, lista]) => (
                  <section key={regione || "tutte"} aria-label={regione || "Tutte le province"}>
                    {regione && <h2 className="border-b bg-muted/40 px-3 py-1.5 text-xs font-semibold">{regione}</h2>}
                    <ul className="divide-y border-b">
                      {lista.map((r) => (
                        <li key={r.chiave} className="px-3 py-2 text-sm">
                          {apri(r, <>
                            <span className="min-w-0 flex-1 truncate">{r.nome}{r.sigla && r.sigla !== r.nome && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.sigla}</span>}</span>
                            {r.tariffe.length === 0 ? <Manca /> : <span className="flex gap-3 font-normal tabular-nums"><span>{costo(r, "comune")}</span><span className="w-20 text-right">{costo(r, "specializzato")}</span></span>}
                          </>)}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provincia</TableHead>
                    <TableHead>Sigla</TableHead>
                    {perCosto && <TableHead>Regione</TableHead>}
                    <TableHead>Costi €/ora {anno}</TableHead>
                    {QUALIFICHE.map((q) => <TableHead key={q.id} className="text-right">{q.breve}</TableHead>)}
                  </TableRow>
                </TableHeader>
                {gruppi.map(([regione, lista]) => (
                  <TableBody key={regione || "tutte"}>
                    {regione && <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={7} className="py-1.5 text-xs font-semibold">{regione}</TableCell></TableRow>}
                    {lista.map((r) => (
                      <TableRow key={r.chiave} className="cursor-pointer whitespace-nowrap" onClick={() => setAperta(r.chiave)}>
                        <TableCell className="py-1.5" onClick={(e) => e.stopPropagation()}>{apri(r, r.nome)}</TableCell>
                        <TableCell className="py-1.5 text-muted-foreground">{r.sigla ?? "—"}</TableCell>
                        {perCosto && <TableCell className="py-1.5">{r.regione}</TableCell>}
                        <TableCell className="py-1.5">{r.tariffe.length === 0 ? <Manca /> : incompleta(r) ? "Da completare" : "Completi"}</TableCell>
                        {QUALIFICHE.map((q) => <TableCell key={q.id} className="py-1.5 text-right tabular-nums">{costo(r, q.id)}</TableCell>)}
                      </TableRow>
                    ))}
                  </TableBody>
                ))}
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {pronto && fonti.length > 0 && <span>Fonte: {fonti.length === 1 ? fonti[0] : `${fonti.length} diverse, scritte in ogni provincia`}</span>}
        <a href={TABELLE_MINISTERO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Tabelle del Ministero <ExternalLink className="h-3 w-3" /></a>
      </p>

      {aperta !== null && (
        <SchedaManodopera key={aperta} tariffe={tariffe} chiave={aperta} anno={anno} onChiudi={() => setAperta(null)} />
      )}
      {adeguaAperto && <AdeguaDialog righe={conCosti} anno={anno} onChiudi={() => setAdeguaAperto(false)} />}
    </PaginaAzienda>
  );
}

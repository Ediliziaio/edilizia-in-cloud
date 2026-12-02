import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, CheckCircle2, Search, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useHrAnagraficheControllo } from "@/hooks/useHrAnagraficheControllo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { GruppoAnagraficheHr, ProfiloControlloHr } from "@/lib/personale/hrAnagraficheControllo";
import { cn } from "@/lib/utils";

const STATI = {
  distinti: { label: "Identificativi diversi", style: "bg-slate-100 text-slate-700" },
  storico_compatibile: { label: "Rapporti storici compatibili", style: "bg-blue-50 text-blue-800" },
  da_verificare: { label: "Collegamenti da verificare", style: "bg-amber-100 text-amber-950" },
  dati_insufficienti: { label: "Dati da completare", style: "bg-amber-50 text-amber-900" },
} as const;
const daVerificare = (g: GruppoAnagraficheHr) => g.stato === "da_verificare" || g.stato === "dati_insufficienti";
type Confronto = GruppoAnagraficheHr & { tipi: GruppoAnagraficheHr["tipo"][] };
const priorita = { distinti: 0, storico_compatibile: 1, dati_insufficienti: 2, da_verificare: 3 };
/** Stessi profili e più riferimenti: un solo confronto, con tutte le evidenze. */
function confrontiUnici(gruppi: GruppoAnagraficheHr[]): Confronto[] {
  const confronti = new Map<string, Confronto>();
  for (const g of gruppi) {
    const key = JSON.stringify(g.profili.map(p => p.id).sort());
    const precedente = confronti.get(key);
    if (!precedente) { confronti.set(key, { ...g, tipi: [g.tipo], evidenze: g.evidenze.map(e => ({ ...e, motivi: [...e.motivi] })) }); continue; }
    precedente.tipi.push(g.tipo);
    if (priorita[g.stato] > priorita[precedente.stato]) precedente.stato = g.stato;
    precedente.evidenzeComplete &&= g.evidenzeComplete;
    for (const e of g.evidenze) {
      const esistente = precedente.evidenze.find(a => [...a.profili].sort().join() === [...e.profili].sort().join());
      if (esistente) {
        esistente.motivi = [...new Set([...esistente.motivi, ...e.motivi])];
        if (priorita[e.stato] > priorita[esistente.stato]) esistente.stato = e.stato;
      }
      else precedente.evidenze.push({ ...e, motivi: [...e.motivi] });
    }
  }
  return [...confronti.values()];
}
const normalizza = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/\s*['‘’ʼ＇`´]\s*/gu, "").replace(/\s+/gu, " ").trim().toLocaleLowerCase("it-IT");
const dataBreve = (data: string | null) => {
  if (!data) return "Non indicata";
  const date = new Date(`${data}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === data
    ? new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeZone: "UTC" }).format(date) : "Data da verificare";
};

export function HrAnagraficheControllo({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { allowed, permissionsLoading, companyId, query, data } = useHrAnagraficheControllo();
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent ampiezza="spazio" struttura="scorrevole" className="sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><UsersRound aria-hidden="true" className="size-5" />{t("Controllo anagrafiche")}</DialogTitle>
        <DialogDescription>{t("Confronta identificativi e periodi di lavoro per scegliere il profilo corretto. Apri le schede per verificare i dati.")}</DialogDescription>
      </DialogHeader>
      {!allowed ? <p role="status" className="p-1 text-sm">{permissionsLoading ? t("Verifica dei permessi in corso…") : t("Controllo anagrafiche non disponibile con i permessi attuali.")}</p>
        : query.isError ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
          <p>{t("Impossibile completare il controllo delle anagrafiche.")}</p>
          <Button className="mt-2 min-h-11" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
        </div> : !data ? <p role="status" className="text-sm">{t("Confronto delle anagrafiche in corso…")}</p>
          : <ControlloRisultati key={companyId} data={data} onClose={onClose} />}
      <DialogFooter><Button variant="outline" className="min-h-11" onClick={onClose}>{t("Fine")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ControlloRisultati({ data, onClose }: { data: NonNullable<ReturnType<typeof useHrAnagraficheControllo>["data"]>; onClose: () => void }) {
  const t = useT();
  const [ricerca, setRicerca] = useState("");
  const [filtro, setFiltro] = useState<"verifica" | "tutti" | "storico">("verifica");
  const confronti = useMemo(() => confrontiUnici(data.gruppi), [data.gruppi]);
  const gruppi = useMemo(() => {
    const testo = normalizza(ricerca.trim());
    return confronti.filter(g => (filtro === "tutti" || (filtro === "verifica" ? daVerificare(g) : g.stato === "storico_compatibile")) &&
      (!testo || g.profili.some(p => normalizza(`${p.nome} ${p.cognome} ${p.matricola ?? ""} ${p.codice_fiscale ?? ""} ${p.reparto ?? ""}`).includes(testo))));
  }, [confronti, ricerca, filtro]);
  const daApprofondire = confronti.filter(daVerificare).length;
  return <div className="space-y-4">
    <dl className="grid grid-cols-3 gap-2 rounded-xl border bg-slate-50 p-3">
      {[["Profili controllati", data.conteggi.profili], ["Profili da confrontare", data.conteggi.profiliCoinvolti], ["Gruppi da approfondire", daApprofondire]].map(([label, count]) =>
        <div key={label} className="min-w-0"><dt className="text-xs text-slate-600">{t(String(label))}</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{count}</dd></div>)}
    </dl>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div role="group" aria-label={t("Gruppi di anagrafiche")} className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:shrink-0">
        {([["verifica", "Da approfondire"], ["tutti", "Tutti"], ["storico", "Storici"]] as const).map(([id, label]) =>
          <Button key={id} size="sm" variant="ghost" aria-pressed={filtro === id} className={cn("min-h-11 px-2 text-xs", filtro === id && "bg-white shadow-sm")}
            onClick={() => setFiltro(id)}>{t(label)}</Button>)}
      </div>
      <div className="relative min-w-0 flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400" />
        <Input aria-label={t("Cerca nel controllo anagrafiche")} placeholder={t("Nome, matricola o codice fiscale…")} className="h-11 pl-9" value={ricerca} onChange={event => setRicerca(event.target.value)} />
      </div>
    </div>
    <p className="text-xs text-slate-600" role="status">{t("{n} gruppi visualizzati", { n: gruppi.length })}{" · "}{t("Lo stesso profilo può comparire in più confronti.")}</p>
    {!data.gruppi.length ? <div className="rounded-xl border p-5 text-sm"><CheckCircle2 aria-hidden="true" className="mb-2 size-6 text-emerald-700" />
      {data.conteggi.profili ? t("Il controllo non ha rilevato nomi o identificativi condivisi fra più profili.") : t("Nessun profilo disponibile per questa azienda.")}</div>
      : !gruppi.length ? <div className="rounded-xl border p-5 text-sm"><p>{t("Nessun gruppo corrisponde ai filtri.")}</p>
        <Button variant="link" className="min-h-11 px-0" onClick={() => { setFiltro("tutti"); setRicerca(""); }}>{t("Mostra tutti i confronti")}</Button></div>
        : <div className="space-y-3">{gruppi.map(g => <GruppoConfronto key={g.id} gruppo={g} onClose={onClose} />)}</div>}
  </div>;
}

function GruppoConfronto({ gruppo: g, onClose }: { gruppo: Confronto; onClose: () => void }) {
  const t = useT();
  const stato = STATI[g.stato];
  const titoli = [...new Set(g.profili.map(p => `${p.nome} ${p.cognome}`))];
  const titolo = titoli.length === 1 ? titoli[0] : titoli.join(" / ");
  return <details className="group overflow-hidden rounded-xl border bg-white">
    <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
      <span className="min-w-0 break-words font-semibold">{titolo}<span className="ml-2 text-xs font-normal text-slate-500">{t("{n} profili", { n: g.profili.length })}</span></span>
      <span className={cn("rounded-full px-2 py-1 text-xs", stato.style)}>{t(stato.label)}</span>
      <span className="text-xs font-medium text-blue-700 group-open:hidden">{t("Confronta profili")}</span>
      <span className="hidden text-xs font-medium text-blue-700 group-open:inline">{t("Riduci confronto")}</span>
    </summary>
    <div className="space-y-3 border-t bg-slate-50/50 p-3 sm:p-4">
      <div className="rounded-lg border bg-white p-3 text-xs text-slate-700">
        <p className="mb-2 font-semibold">{g.tipi.map(tipo => t(tipo === "nome" ? "Nome condiviso" : tipo === "codice_fiscale" ? "Codice fiscale condiviso" : "Collegamento dipendente condiviso")).join(" · ")}</p>
        <ul className="list-disc space-y-1 pl-4">{g.evidenze.map((e, i) => <li key={i}>
          {t("Profili {a} e {b}", { a: g.profili.findIndex(p => p.id === e.profili[0]) + 1, b: g.profili.findIndex(p => p.id === e.profili[1]) + 1 })}: {e.motivi.map(m => t(m)).join(" · ")}
        </li>)}</ul>
        {!g.evidenzeComplete && <p className="mt-2 font-semibold text-amber-900">{t("Confronto parziale: mostrate {n} di {totale} coppie.", { n: g.evidenze.length, totale: g.coppieTotali })}</p>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">{g.profili.map((p, index) => <SchedaConfronto key={p.id} profilo={p} indice={index + 1} onClose={onClose} />)}</div>
    </div>
  </details>;
}

function SchedaConfronto({ profilo: p, indice, onClose }: { profilo: ProfiloControlloHr; indice: number; onClose: () => void }) {
  const t = useT();
  const righe = [["Matricola", p.matricola], ["Codice fiscale", p.codice_fiscale], ["Reparto", p.reparto],
    ["Assunzione", dataBreve(p.data_assunzione)], ["Cessazione", dataBreve(p.data_cessazione)],
    ["Stato", p.attivo == null ? "Da verificare" : p.attivo ? "Attivo" : "Inattivo"]];
  return <article className="min-w-0 rounded-lg border bg-white p-3">
    <p className="text-xs font-medium text-slate-500">{t("Profilo {n}", { n: indice })}</p>
    <h3 className="mt-1 break-words text-sm font-semibold">{p.nome} {p.cognome}</h3>
    <dl className="my-3 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2 gap-y-2 text-xs">{righe.map(([label, value]) =>
      <div className="contents" key={label}><dt className="text-slate-500">{t(label!)}</dt><dd className="break-words font-medium">{value ? t(value) : t("Non indicato")}</dd></div>)}</dl>
    <Button asChild size="sm" variant="outline" className="min-h-11 w-full gap-1">
      <Link to={`/azienda/personale?${new URLSearchParams({ tab: "profili", hr_profilo: p.id })}`} onClick={onClose}
        aria-label={t("Apri profilo {n}: {nome}", { n: indice, nome: `${p.nome} ${p.cognome}` })}>{t("Apri profilo")}<ArrowUpRight aria-hidden="true" className="size-3.5" /></Link>
    </Button>
  </article>;
}

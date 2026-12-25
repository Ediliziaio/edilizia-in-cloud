/**
 * Commesse → Rapportini → Rendiconti → «Storico mensili» (19/12/2026, chiesto da Impresa Vulcano):
 * tutti i rendiconti di periodo già composti (`appalto_sal`), numerati, con committente, commessa,
 * periodo e totale: chi li manda deve ritrovare cosa ha generato, inviato e fatturato.
 * Pensato per centinaia di righe: ricerca, stato a pastiglie coi conteggi, colonne ordinabili, pagine.
 * Un clic apre il rendiconto nel pannello laterale (stampa, invio, fattura).
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, FileSpreadsheet, Search, X } from "lucide-react";
import { DocumentiVuoti } from "@/components/orders/DocumentiVuoti";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { CorniceRendiconti } from "@/components/orders/CorniceRendiconti";
import { PannelloRendicontoPeriodo, type BersaglioPannello } from "@/components/orders/PannelloRendicontoPeriodo";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { STATI_SAL } from "@/lib/appalto/rendiconto";
import { cn } from "@/lib/utils";

interface RigaSal {
  id: string; contratto_id?: string | null; numero: number; stato: string; committente_id: string | null; order_id: string | null;
  periodo_dal: string | null; periodo_al: string | null; totale: number | null; netto: number | null;
  inviato_at: string | null; documento_fiscale_id: string | null; created_at: string;
}
export interface VoceStorico extends RigaSal { committente: string; commessa: string | null }

const giornoIT = (iso: string | null) => {
  if (!iso) return "—";
  const [a, m, g] = iso.slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};
const piega = (s: string | null | undefined) => (s ?? "").toLocaleLowerCase("it").normalize("NFD").replace(/[̀-ͯ]/g, "");

type Db = { from: (t: string) => any };

async function leggiStorico(companyId: string): Promise<VoceStorico[]> {
  const db = supabase as unknown as Db;
  const { data, error } = await db.from("appalto_sal")
    .select("id, numero, stato, contratto_id, committente_id, order_id, periodo_dal, periodo_al, totale, netto, inviato_at, documento_fiscale_id, created_at")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) throw error;
  const righe = (data ?? []) as RigaSal[];
  const clienti = [...new Set(righe.map((r) => r.committente_id).filter(Boolean))] as string[];
  const commesse = [...new Set(righe.map((r) => r.order_id).filter(Boolean))] as string[];
  const [p, o] = await Promise.all([
    clienti.length ? db.from("profiles").select("id, first_name, last_name, business_name").in("id", clienti) : { data: [], error: null },
    commesse.length ? db.from("orders_visibili").select("id, order_code, description").in("id", commesse) : { data: [], error: null },
  ]);
  if (p.error) throw p.error;
  if (o.error) throw o.error;
  const nomi = new Map<string, string>((p.data ?? []).map((x: { id: string; first_name?: string | null; last_name?: string | null; business_name?: string | null }) =>
    [x.id, (x.business_name ?? "").trim() || [x.first_name, x.last_name].filter(Boolean).join(" ").trim() || "—"]));
  const ordini = new Map<string, string>((o.data ?? []).map((x: { id: string; order_code?: string | null; description?: string | null }) =>
    [x.id, [x.order_code, x.description].filter(Boolean).join(" · ") || x.id]));
  return righe.map((r) => ({
    ...r,
    totale: r.totale == null ? null : Number(r.totale),
    netto: r.netto == null ? null : Number(r.netto),
    committente: r.committente_id ? nomi.get(r.committente_id) ?? "—" : "—",
    commessa: r.order_id ? ordini.get(r.order_id) ?? null : null,
  }));
}

type Colonna = "numero" | "committente" | "periodo" | "totale";
const STATI = ["bozza", "inviato", "approvato", "fatturato"] as const;
const PAGINA = 50;

export default function StoricoRendicontiPeriodo({ viste }: { viste?: ReactNode }) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canViewOrderAmounts } = usePermissions();
  const [cerca, setCerca] = useState("");
  const [committente, setCommittente] = useState("");
  const [stato, setStato] = useState<string>("");
  const [anno, setAnno] = useState("");
  const [ordine, setOrdine] = useState<{ col: Colonna; su: boolean }>({ col: "periodo", su: false });
  const [pagina, setPagina] = useState<{ chiave: string; n: number }>({ chiave: "", n: PAGINA });
  const [pannello, setPannello] = useState<BersaglioPannello | null>(null);

  const lettura = useQuery({
    queryKey: ["appalto-sal", "storico-azienda", companyId],
    enabled: !!companyId && canViewOrderAmounts,
    queryFn: () => leggiStorico(companyId!),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const tutte = useMemo(() => lettura.data ?? [], [lettura.data]);
  const opzioniCommittenti = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of tutte) if (r.committente_id) m.set(r.committente_id, r.committente);
    return [{ value: "", label: tr("Tutti i committenti") }, ...[...m].sort((a, b) => a[1].localeCompare(b[1], "it")).map(([value, label]) => ({ value, label }))];
  }, [tutte, tr]);
  const anni = useMemo(() => [...new Set(tutte.map((r) => (r.periodo_al ?? r.created_at).slice(0, 4)))].sort().reverse(), [tutte]);

  // Prima i filtri che non sono lo stato: le pastiglie contano dentro quelli.
  const base = useMemo(() => {
    const parole = piega(cerca).split(/\s+/).filter(Boolean);
    return tutte.filter((r) => (!committente || r.committente_id === committente)
      && (!anno || (r.periodo_al ?? r.created_at).startsWith(anno))
      && (parole.length === 0 || parole.every((p) => piega(`n${r.numero} ${r.numero} ${r.committente} ${r.commessa ?? ""}`).includes(p))));
  }, [tutte, cerca, committente, anno]);
  const conteggi = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of base) m.set(r.stato, (m.get(r.stato) ?? 0) + 1);
    return m;
  }, [base]);
  const visibili = useMemo(() => {
    const filtrati = base.filter((r) => !stato || (stato === "aperti" ? r.stato !== "fatturato" : r.stato === stato));
    const v = (r: VoceStorico): string | number => ordine.col === "numero" ? r.numero
      : ordine.col === "committente" ? `${r.committente} ${String(r.numero).padStart(6, "0")}`
      : ordine.col === "totale" ? r.totale ?? 0
      : `${r.periodo_al ?? ""}${r.created_at}`;
    return [...filtrati].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "it");
      return ordine.su ? c : -c;
    });
  }, [base, stato, ordine]);

  // Cambiati i filtri si riparte dalla prima pagina.
  const chiavePagina = JSON.stringify([cerca, committente, anno, stato, ordine]);
  const quanti = pagina.chiave === chiavePagina ? pagina.n : PAGINA;
  const setQuanti = (f: (q: number) => number) => setPagina({ chiave: chiavePagina, n: f(quanti) });

  if (!canViewOrderAmounts) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
    </p>;
  }
  if (lettura.isLoading) return <CorniceRendiconti viste={viste}><Skeleton className="h-48 w-full rounded-xl" /></CorniceRendiconti>;
  if (lettura.isError) {
    return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {messaggioErrore(lettura.error, tr("Elenco non caricato"))}
      <Button size="sm" variant="outline" onClick={() => void lettura.refetch()}>{tr("Riprova")}</Button>
    </div>;
  }

  const totale = visibili.reduce((s, r) => s + (r.totale ?? 0), 0);
  const daFatturare = visibili.filter((r) => r.stato !== "fatturato").reduce((s, r) => s + (r.totale ?? 0), 0);
  const filtriAttivi = !!(cerca.trim() || committente || anno || stato);
  const ordina = (col: Colonna) => setOrdine((o) => ({ col, su: o.col === col ? !o.su : col === "committente" }));
  const testa = (col: Colonna, etichetta: string, destra = false) => (
    <th scope="col" aria-sort={ordine.col === col ? (ordine.su ? "ascending" : "descending") : undefined} className={cn("px-3 py-2 font-medium", destra && "text-right")}>
      <button type="button" onClick={() => ordina(col)} className={cn("inline-flex items-center gap-1 hover:text-slate-900", ordine.col === col && "text-slate-900")}>
        {etichetta}
        {ordine.col === col && (ordine.su ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  );
  const pastiglia = (id: string, etichetta: string, n: number) => (
    <button key={id} type="button" aria-pressed={stato === id} onClick={() => setStato(stato === id ? "" : id)}
      className={cn("whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px]", stato === id ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : "border-slate-200 bg-white text-slate-600 hover:border-slate-400")}>
      {etichetta} <span className="tabular-nums opacity-70">{n}</span>
    </button>
  );
  const apri = (r: VoceStorico) => r.committente_id && setPannello({ committenteId: r.committente_id, committente: r.committente, orderId: r.order_id, commessa: r.commessa, salId: r.id });

  return (
    <CorniceRendiconti viste={viste}
      numeri={[
        { etichetta: tr("Rendiconti"), valore: visibili.length },
        { etichetta: tr("Totale"), valore: formatCurrency(totale) },
        daFatturare > 0 && { etichetta: tr("Da fatturare"), valore: formatCurrency(daFatturare), tono: "ambra" },
      ]}
      filtri={<>
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca numero, committente, commessa")} aria-label={tr("Cerca numero, committente, commessa")} className="h-8 pl-8 pr-7 text-xs" />
          {cerca && <button type="button" aria-label={tr("Cancella")} onClick={() => setCerca("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>}
        </div>
        <OfficeSelect label={tr("Committente")} value={committente} onValueChange={setCommittente} options={opzioniCommittenti} className="h-8 w-44 text-xs max-sm:flex-1" />
        <OfficeSelect label={tr("Anno")} value={anno} onValueChange={setAnno}
          options={[{ value: "", label: tr("Tutti gli anni") }, ...anni.map((a) => ({ value: a, label: a }))]} className="h-8 w-28 text-xs" />
        {filtriAttivi && <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setCerca(""); setCommittente(""); setAnno(""); setStato(""); }}><X className="mr-1 h-3.5 w-3.5" />{tr("Togli i filtri")}</Button>}
      </>}
      sotto={<div className="flex flex-wrap items-center gap-1.5 pt-2">
        {pastiglia("", tr("Tutti"), base.length)}
        {pastiglia("aperti", tr("Da fatturare"), base.filter((r) => r.stato !== "fatturato").length)}
        {STATI.map((s) => pastiglia(s, tr(STATI_SAL[s].etichetta), conteggi.get(s) ?? 0))}
      </div>}>

      {visibili.length === 0 ? (
        <DocumentiVuoti icona={FileSpreadsheet}>
          {tutte.length === 0
            ? tr("Nessun rendiconto mensile ancora composto. Si compone da «Da fatturare».")
            : tr("Nessun rendiconto con questi filtri.")}
        </DocumentiVuoti>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <caption className="sr-only">{tr("Storico dei rendiconti mensili")}</caption>
            <thead className="bg-slate-50 text-left text-[11px] text-slate-500">
              <tr>
                {testa("numero", tr("N."))}
                {testa("committente", tr("Committente"))}
                <th scope="col" className="px-3 py-2 font-medium">{tr("Commessa")}</th>
                {testa("periodo", tr("Periodo"))}
                {testa("totale", tr("Totale"), true)}
                <th scope="col" className="px-3 py-2 font-medium">{tr("Stato")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Inviato")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Fattura")}</th>
              </tr>
            </thead>
            <tbody>
              {visibili.slice(0, quanti).map((r) => (
                <tr key={r.id} onClick={() => apri(r)} tabIndex={r.committente_id ? 0 : -1}
                  onKeyDown={(e) => { if (e.key === "Enter") apri(r); }}
                  className={cn("border-t border-slate-100", r.committente_id && "cursor-pointer hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none",
                    pannello?.salId === r.id && "bg-slate-100")}>
                  <td className="px-3 py-1.5 font-semibold tabular-nums">{r.numero}</td>
                  <td className="max-w-[14rem] truncate px-3 py-1.5 font-medium text-slate-900" title={r.committente}>{r.committente}</td>
                  <td className="max-w-[18rem] truncate px-3 py-1.5 text-slate-700" title={r.commessa ?? undefined}>{r.commessa ?? <span className="text-slate-500">{tr("Cumulativo")} · {r.contratto_id?.slice(0,8) ?? tr("Senza contratto")}</span>}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-600">{giornoIT(r.periodo_dal)} – {giornoIT(r.periodo_al)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums">{r.totale == null ? "—" : formatCurrency(r.totale)}</td>
                  <td className="px-3 py-1.5">
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium",
                      r.stato === "fatturato" ? "bg-emerald-50 text-emerald-700" : r.stato === "bozza" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700")}>
                      {tr(STATI_SAL[r.stato]?.etichetta ?? r.stato)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-600">{r.inviato_at ? giornoIT(r.inviato_at) : "—"}</td>
                  <td className="px-3 py-1.5">{r.documento_fiscale_id ? <span className="text-emerald-700">{tr("Collegata")}</span> : <span className="text-slate-300">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibili.length > quanti && (
            <div className="flex items-center justify-center gap-3 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
              <span>{tr("{n} di {tot}", { n: quanti, tot: visibili.length })}</span>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setQuanti((q) => q + PAGINA)}>{tr("Mostra altri")}</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setQuanti(() => visibili.length)}>{tr("Mostra tutti")}</Button>
            </div>
          )}
        </div>
      )}

      <PannelloRendicontoPeriodo bersaglio={pannello} onClose={() => setPannello(null)} />
    </CorniceRendiconti>
  );
}

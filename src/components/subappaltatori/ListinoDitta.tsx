/**
 * Scheda subappaltatore → «Listino» (10/11/2026, lotto 2 di docs/piano-subappalto-computo-listino.md).
 *
 * Le voci di manodopera e servizi dell'azienda con accanto il prezzo che chiede questa ditta, più
 * le voci che ha solo lei. Si scrive una volta e vale per tutte le commesse: «Ditte e contratti» e
 * «Aggiungi manodopera» propongono questi prezzi. Il salvataggio passa da `listino_ditta_salva`:
 * un prezzo che valeva già si chiude e se ne apre uno nuovo dalla data scelta, così la storia resta
 * e i contratti già fatti non cambiano.
 * Si vede solo col permesso sui costi; si modifica col permesso sul listino.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, FileUp, History, Loader2, Pencil, Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import { unitaPerListino } from "@/lib/subappaltatori/abbinamentoListino";
import { invalidateAllTariffe } from "@/lib/tariffeQueryKeys";
import { GRUPPI_LAVORAZIONE, gruppoLavorazione, type GruppoLavorazione } from "@/lib/tariffe/costoLavorazione";
import { capitoloDellaTariffa } from "@/lib/tariffe/listinoModulo";
import { costoTariffaConosciuto, formatPrezzoUnitario } from "@/lib/tariffe/economiaTariffa";
import { unitaTariffa } from "@/lib/listino/costoTariffa";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { vociListinoPerDitta } from "@/lib/orders/costoDitta";
import { margineUnitarioDitta, variazioniListino, conPrezzoAtteso, prezziPerVoce, righeDaSalvare, scartoDalCosto, type PrezzoDitta } from "@/lib/subappaltatori/listinoDitta";
import { oggiInItalia } from "../../../shared/silvio-commessa/date.ts";
import { ImportaListinoDittaDialog } from "./ImportaListinoDittaDialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// Colonne recenti (subappaltatore_id): passiamo dal client non tipizzato come il resto del modulo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const ModificaVoceDitta = lazy(() => import("@/pages/azienda/settings/SettingsTariffe")
  .then(m => ({ default: m.ModificaVoceDitta })));
type Tariffa = import("@/pages/azienda/settings/SettingsTariffe/types").Tariffa;

interface VoceListino {
  originale: Tariffa;
  vendita: number | null; gruppo: GruppoLavorazione; capitolo: string | null;
  id: string; nome: string; codice: string | null; tipo: string; unita: string; costo: number | null;
  external_team_id: string | null; subappaltatore_id: string | null;
}

const UNITA_VOCE_NUOVA = [
  { valore: "mq", nome: "mq" }, { valore: "ml", nome: "ml" },
  { valore: "mc", nome: "mc" }, { valore: "pz", nome: "pezzo" },
  { valore: "h", nome: "ora" }, { valore: "gg", nome: "giornata" },
  { valore: "mese", nome: "mese" }, { valore: "kg", nome: "kg" },
  { valore: "km", nome: "km" }, { valore: "a_corpo", nome: "a corpo" },
] as const;

const data = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const unitaBreve = (u: string) => (u === "a_corpo" ? "a corpo" : u);
/** «38,00», «14,5550»: due decimali almeno, senza punto delle migliaia (la casella si riscrive). */
const prezzoInCasella = (n: number) => Number(n).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false });

export function ListinoDitta({ companyId, anagraficaId, nomeDitta, consultazione = false, onPendenti }: { onPendenti?:(valore:boolean)=>void; companyId: string; anagraficaId: string; nomeDitta: string; consultazione?: boolean }) {
  return <EditorDitta key={companyId + "/" + anagraficaId} {...{ companyId, anagraficaId, nomeDitta, consultazione, onPendenti }} />;
}

function EditorDitta({ companyId, anagraficaId, nomeDitta, consultazione, onPendenti }: Parameters<typeof ListinoDitta>[0]) {
  const tr = useT();
  const { canViewCosts, canViewMargins, canEditSettingsPricing, solaLettura } = usePermissions();
  const puoScrivere = !consultazione && canViewCosts && canEditSettingsPricing && !solaLettura;
  const qc = useQueryClient();
  const oggi = oggiInItalia();

  const chiave = ["listino-ditta", companyId, anagraficaId];
  const dati = useQuery({
    queryKey: chiave,
    enabled: canViewCosts && !!companyId && !!anagraficaId,
    queryFn: async () => {
      const [voci, prezzi, squadre] = await Promise.all([
        loadCatalogPages((from, to) => supabase.from("tariffe_aziendali")
          .select("id, company_id, nome, descrizione, codice, tipo, fonte, vertical_associato, piano_base, prezzo_piano_aggiuntivo, incidenza_manodopera_pct, prezzo_modo, ricarico_pct, unita, unita_fatturazione, prezzo_costo, costo_interno, costo_default, prezzo_vendita, custom_field_values, attiva, attivo, external_team_id, subappaltatore_id")
          .eq("company_id", companyId).order("nome").order("id").range(from, to)),
        loadCatalogPages<PrezzoDitta>((from, to) => db.from("tariffa_costi_varianti")
          .select("id, tariffa_id, nome, costo, is_default, attivo, sort_order, valid_from, valid_to, created_at")
          .eq("company_id", companyId).eq("subappaltatore_id", anagraficaId).order("id").range(from, to)),
        db.from("external_teams").select("id").eq("company_id", companyId).eq("subappaltatore_id", anagraficaId),
      ]);
      if (squadre.error) throw squadre.error;
      const tutte: VoceListino[] = voci
        .filter((t) => t.attivo !== false && t.attiva !== false)
        .map((t) => ({
          originale: t as Tariffa,
          id: t.id, nome: String(t.nome ?? ""), codice: (t.codice as string | null) ?? null, tipo: String(t.tipo ?? ""),
          unita: unitaTariffa(t), costo: costoTariffaConosciuto(t),
          vendita: Number(t.prezzo_vendita) > 0 ? Number(t.prezzo_vendita) : null,
          gruppo: gruppoLavorazione(t),
          capitolo: capitoloDellaTariffa(t),
          external_team_id: (t.external_team_id as string | null) ?? null, subappaltatore_id: (t.subappaltatore_id as string | null) ?? null,
        }));
      const ids = new Set<string>((squadre.data ?? []).map((s: { id: string }) => s.id));
      const proprie = vociListinoPerDitta(tutte, { anagraficaId, squadreIds: ids });
      return { voci: proprie, prezzi };
    },
  });

  const [variazione, setVariazione] = useState("");
  const [tipoVariazione, setTipoVariazione] = useState("");
  const [daCosto, setDaCosto] = useState(false);
  const [base, setBase] = useState<PrezzoDitta[] | null>(null);
  const [modifiche, setModifiche] = useState<Record<string, string>>({});
  const pendenti=Object.keys(modifiche).length>0;
  useEffect(()=>{
    onPendenti?.(pendenti);
    if(!pendenti)return;
    const avvisa=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=""};
    window.addEventListener("beforeunload",avvisa);
    return ()=>{window.removeEventListener("beforeunload",avvisa);onPendenti?.(false)};
  },[pendenti,onPendenti]);
  const [validoDal, setValidoDal] = useState(oggi);
  const [cerca, setCerca] = useState("");
  const [macro, setMacro] = useState("");
  const [stato, setStato] = useState(consultazione ? "quotate" : "");
  const [chiusi, setChiusi] = useState(new Set<string>());
  function toggleGruppo(id: string) {
    setChiusi(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const [storiaAperta, setStoriaAperta] = useState(false);
  const [inModifica, setInModifica] = useState<Tariffa | null>(null);
  const [voceNuova, setVoceNuova] = useState(false);
  const [caricaFile, setCaricaFile] = useState(false);

  // I prezzi del giorno da cui valgono le modifiche: è lo stesso giorno su cui ragiona listino_ditta_salva.
  const perVoce = useMemo(() => prezziPerVoce(base ?? dati.data?.prezzi ?? [], validoDal), [base, dati.data, validoDal]);
  const { righe: daSalvare, errori } = useMemo(() => righeDaSalvare(modifiche, perVoce), [modifiche, perVoce]);
  const idModificati = useMemo(() => new Set(daSalvare.map(r => r.tariffa_id)), [daSalvare]);
  const conPrezzo = useMemo(() => (dati.data?.voci ?? []).filter(v => perVoce.get(v.id)?.principale).length, [dati.data, perVoce]);
  const storia = useMemo(() => (dati.data?.voci ?? []).flatMap((v) => (perVoce.get(v.id)?.storia ?? []).map((p) => ({ voce: v, p }))), [dati.data, perVoce]);

  const visibili = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return (dati.data?.voci ?? [])
      .filter(v => !macro || v.gruppo === macro)
      .filter(v => {
        const prezzo = perVoce.get(v.id)?.principale?.costo;
        if (stato === "quotate") return prezzo != null;
        if (stato === "mancanti") return prezzo == null;
        if (stato === "perdita") return canViewMargins && v.vendita != null && prezzo != null && prezzo > v.vendita;
        return true;
      })
      .filter((v) => !q || `${v.codice ?? ""} ${v.nome} ${v.capitolo ?? ""}`.toLowerCase().includes(q))
      // Prima le voci della ditta, poi quelle con un suo prezzo, poi le altre.
      .sort((a, b) => Number(!!b.subappaltatore_id || !!b.external_team_id) - Number(!!a.subappaltatore_id || !!a.external_team_id)
        || Number(!!perVoce.get(b.id)?.principale) - Number(!!perVoce.get(a.id)?.principale)
        || a.nome.localeCompare(b.nome, "it"));
  }, [dati.data, cerca, macro, stato, canViewMargins, perVoce]);

  const gruppi = useMemo(() => GRUPPI_LAVORAZIONE.map(g => {
    const righe = visibili.filter(v => v.gruppo === g.id);
    return { ...g, righe, totale: dati.data?.voci.filter(v => v.gruppo === g.id).length,
      quotate: righe.filter(v => perVoce.get(v.id)?.principale).length };
  }).filter(g => g.totale), [dati.data, visibili, perVoce]);

  const proposta = useMemo(() => variazioniListino(visibili, perVoce, tipoVariazione, variazione, daCosto),
    [visibili, perVoce, tipoVariazione, variazione, daCosto]);

  const salva = useMutation({
    mutationFn: async () => {
      if (errori.length) throw new Error("Alcuni prezzi non si leggono: correggili prima di salvare.");
      if (!daSalvare.length) return null;
      const { data: esito, error } = await db.rpc("listino_ditta_salva", { p_subappaltatore: anagraficaId, p_valido_dal: validoDal, p_righe: daSalvare.map(r => conPrezzoAtteso(r, perVoce)) });
      if (error) throw error;
      return esito as { nuovi: number; corretti: number; chiusi: number } | null;
    },
    onSuccess: (esito) => {
      setBase(null);
      setModifiche({});
      invalidateAllTariffe(qc);
      if (esito) toast.success(esito.chiusi ? tr("Listino di {nomeDitta} salvato: {scritti} prezzi scritti, {chiusi} tolti.", { nomeDitta, scritti: esito.nuovi + esito.corretti, chiusi: esito.chiusi }) : tr("Listino di {nomeDitta} salvato: {scritti} prezzi scritti.", { nomeDitta, scritti: esito.nuovi + esito.corretti }));
    },
    onError: (e: Error) => toast.error(e.message || tr("Salvataggio non riuscito.")),
  });

  if (!canViewCosts) return <p className="text-sm text-muted-foreground">{tr("Il listino della ditta si vede con il permesso sui costi.")}</p>;
  if (dati.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tr("Caricamento del listino…")}</p>;
  if (dati.isError) return <p role="alert" className="text-sm text-destructive">{tr("Listino non disponibile.")} <Button variant="link" className="h-auto p-0" onClick={() => void dati.refetch()}>{tr("Riprova")}</Button></p>;

  const voci = dati.data?.voci ?? [];
  return (
    <div className="min-w-0 max-w-full space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {/* Su telefono il testo prende tutta la riga e i pulsanti vanno sotto. */}
        <div className="min-w-[min(100%,20rem)] flex-1">
          <h3 className="mb-1 text-lg font-semibold tracking-tight">{tr("Listino di {nomeDitta}", { nomeDitta: String(nomeDitta ?? "") })}</h3>
          <p className="text-xs text-muted-foreground">
            {tr("{conPrezzo} voci con un prezzo della ditta su {n}", { conPrezzo, n: voci.length })}{validoDal !== oggi ? ` ${tr("(prezzi al {validoDal})", { validoDal: String(data(validoDal) ?? "") })}` : ""}{tr(". Valido per tutte le commesse. I contratti esistenti restano invariati.")}
          </p>
        </div>
        {puoScrivere && (
          <>
            <Button size="sm" variant="outline" disabled={pendenti} title={Object.keys(modifiche).length ? tr("Salva prima le modifiche a mano") : undefined}
              onClick={() => setCaricaFile(true)}><FileUp className="mr-1 h-4 w-4" />{tr("Carica listino")}</Button>
            <Button size="sm" disabled={pendenti} onClick={() => setVoceNuova(true)}><Plus className="mr-1 h-4 w-4" />{tr("Aggiungi lavorazione")}</Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => { setCerca(e.target.value); setChiusi(new Set()); }} placeholder={tr("Cerca voce, codice o capitolo")} className="h-9 pl-8" aria-label={tr("Cerca nel listino")} />
        </div>
        <select aria-label={tr("Macro lavorazione")} className="h-9 max-w-full rounded-md border bg-background px-2 text-sm" value={macro} onChange={e => { setMacro(e.target.value); setChiusi(new Set()); }}>
          <option value="">{tr("Tutte le lavorazioni")} ({voci.length})</option>
          {gruppi.map(g => <option key={g.id} value={g.id}>{tr(g.nome)} ({g.totale})</option>)}
        </select>
        <select aria-label={tr("Stato prezzi")} className="h-9 max-w-full rounded-md border bg-background px-2 text-sm" value={stato} onChange={e => { setStato(e.target.value); setChiusi(new Set()); }}>
          <option value="">{tr("Tutti i prezzi")}</option>
          <option value="quotate">{tr("Con prezzo ditta")}</option>
          <option value="mancanti">{tr("Da quotare")}</option>
          {canViewMargins && <option value="perdita">{tr("In perdita")}</option>}
        </select>
        {storia.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setStoriaAperta((x) => !x)}><History className="mr-1 h-4 w-4" />{tr("Prezzi passati ({n})", { n: storia.length })}</Button>
        )}
      </div>

      {puoScrivere && conPrezzo > 0 && !Object.keys(modifiche).length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-primary">{tr("Aggiorna i prezzi")}</summary>
          <p className="mt-1 text-xs text-muted-foreground">{tr("Si applica alle voci filtrate con prezzo, anche nei gruppi chiusi.")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select className="rounded border bg-background p-2" aria-label={tr("Categoria")} value={tipoVariazione} onChange={e => setTipoVariazione(e.target.value)}>
              <option value="">{tr("Tutte le categorie")}</option>
              {Array.from(new Set(voci.map(v=>v.tipo))).filter(Boolean).map(tipo=><option key={tipo} value={tipo}>{tipo}</option>)}
            </select>
            <label className="flex items-center gap-1">
              {daCosto ? tr("Ricarico %") : tr("Variazione") + " %"}
              <Input value={variazione} className="w-24" placeholder={daCosto ? "10" : "+5 / -10"} onChange={e => setVariazione(e.target.value)} />
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={daCosto} onChange={e => setDaCosto(e.target.checked)} />{tr("Calcola dal costo aziendale")}</label>
            <Button type="button" size="sm" disabled={!proposta.length || salva.isPending} onClick={()=>{
              setBase(dati.data?.prezzi ?? []);
              setModifiche(Object.fromEntries(proposta.map(r=>[r.id,prezzoInCasella(r.nuovo)])));
              setVariazione(""); setTipoVariazione(""); setDaCosto(false);
            }}>{tr("Applica")} ({proposta.length})</Button>
          </div>
          {proposta.length > 0 && <ul className="mt-2 max-h-44 overflow-y-auto rounded border p-2 text-xs">
            {proposta.map(r => <li className="flex justify-between gap-2 py-1" key={r.id}>
              <span>{r.nome}</span><span className="whitespace-nowrap tabular-nums">{prezzoInCasella(r.attuale)} → {prezzoInCasella(r.nuovo)} €</span>
            </li>)}
          </ul>}
        </details>
      )}

      {storiaAperta && storia.length > 0 && (
        <ul className="space-y-1 rounded-md border bg-muted/30 p-2 text-xs">
          {storia.map(({ voce, p }) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2">
              <span className="min-w-0 truncate">{voce.nome}{p.nome && !p.nome.startsWith(nomeDitta) ? ` · ${p.nome}` : ""}</span>
              {puoScrivere && !salva.isPending && p.valid_to && p.valid_to < validoDal && modifiche[voce.id] == null && (
                <button type="button" className="text-primary underline" onClick={()=>{
                  setBase(base ?? dati.data?.prezzi ?? []);
                  setModifiche(m=>({...m,[voce.id]:prezzoInCasella(p.costo)}));
                }}>{tr("Ripristina")}</button>
              )}
              <span className="tabular-nums text-muted-foreground">{formatCurrency(p.costo)}/{unitaBreve(voce.unita)} {p.valid_to ? tr("· dal {valid_from} al {valid_to}", { valid_from: String(data(p.valid_from) ?? ""), valid_to: String(data(p.valid_to) ?? "") }) : tr("· dal {valid_from}", { valid_from: String(data(p.valid_from) ?? "") })}</span>
            </li>
          ))}
        </ul>
      )}

      {voci.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tr("Il listino di manodopera e servizi dell'azienda è vuoto: aggiungi le voci in Impostazioni → Listino manodopera, oppure una voce sua di questa ditta.")}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground lg:hidden">{tr("Scorri la tabella verso sinistra per confrontare i prezzi →")}</p>
          <div className="max-h-[min(68dvh,52rem)] scroll-px-2 overflow-auto rounded-lg border bg-background shadow-sm"
            tabIndex={0} role="region" aria-label={tr("Confronto prezzi per lavorazione")}>
            <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-right text-[13px] tabular-nums">
              <thead className="sticky top-0 z-30 bg-slate-100 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <tr className="[&>th]:border-b [&>th]:px-2.5 [&>th]:py-3 [&>th]:font-semibold">
                  <th scope="col" className="text-left">{tr("Codice")}</th>
                  <th scope="col" className="sticky left-0 z-10 bg-slate-100 text-left dark:bg-slate-900">{tr("Lavorazione")}</th>
                  <th scope="col" className="text-center">U.M.</th>
                  <th scope="col">{tr("Vendita cliente")}</th>
                  <th scope="col">{tr("Costo aziendale")}</th>
                  <th scope="col" className="bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100">{tr("Prezzo ditta (€)")}</th>
                  <th scope="col" title={tr("Differenza del prezzo ditta rispetto al costo aziendale")}>{tr("Δ costo %")}</th>
                  {canViewMargins && <>
                    <th scope="col">{tr("Margine / unità")}</th>
                    <th scope="col">{tr("Margine %")}</th>
                  </>}
                  <th scope="col">{tr("Valido dal")}</th>
                  <th scope="col" className="text-left">{tr("Listino")}</th>
                  <th scope="col" className="text-left">{tr("Capitolo")}</th>
                </tr>
              </thead>
              {gruppi.filter(g => g.righe.length).map(g => (
                <tbody key={g.id}>
                  <tr className="bg-slate-50 dark:bg-slate-900/80">
                    <th scope="rowgroup" colSpan={canViewMargins ? 12 : 10} className="border-b text-left">
                      <button type="button" className="sticky left-0 flex w-fit max-w-[85vw] items-center gap-2 px-2.5 py-2 text-xs font-semibold tracking-wide text-slate-700 hover:text-primary dark:text-slate-200"
                        aria-expanded={!chiusi.has(g.id)} onClick={() => toggleGruppo(g.id)}>
                        <ChevronDown className={`size-4 shrink-0 ${chiusi.has(g.id) ? "-rotate-90" : ""}`} />
                        <span className="truncate">{tr(g.nome)}</span>
                        <span className="rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium tracking-normal text-muted-foreground">
                          {tr("{n} di {tot} con prezzo", { n: g.quotate, tot: g.righe.length })}
                        </span>
                      </button>
                    </th>
                  </tr>
                  {!chiusi.has(g.id) && g.righe.map(v => {
                    const pv = perVoce.get(v.id);
                    const valore = modifiche[v.id] ?? (pv?.principale ? prezzoInCasella(pv.principale.costo) : "");
                    const numero = valore.trim() ? parseAssignmentAmount(valore, 4) : null;
                    const scarto = scartoDalCosto(numero, v.costo);
                    const margine = margineUnitarioDitta(v.vendita, numero);
                    const sbagliato = errori.includes(v.id);
                    const cambiato = idModificati.has(v.id);
                    const tinta = margine && margine.euro < 0 ? "text-destructive" : margine && margine.euro > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground";
                    const modifica = tr("Modifica gruppo, vendita e costo di {nome}", { nome: v.nome });
                    return (
                      <tr key={v.id} className="group bg-background hover:bg-muted/40 focus-within:bg-blue-50/50 dark:focus-within:bg-muted/40 [&>td]:border-b [&>td]:px-2.5 [&>td]:py-1.5">
                        <td className="text-left font-mono text-xs text-muted-foreground">{v.codice || "—"}</td>
                        <th scope="row" className="sticky left-0 z-10 border-b border-r bg-background px-2.5 text-left font-medium group-hover:bg-muted">
                          <div className="flex items-center gap-1.5">
                            <span className="w-[33vw] min-w-24 truncate sm:w-[clamp(12rem,21vw,28rem)]" title={v.nome}>{v.nome}</span>
                            {puoScrivere && <button type="button" className="inline-flex shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-primary disabled:opacity-40"
                              disabled={pendenti || salva.isPending} onClick={() => setInModifica(v.originale)}
                              aria-label={modifica} title={pendenti ? tr("Salva o annulla prima i prezzi in modifica") : modifica}>
                              <Pencil className="size-3.5" />
                            </button>}
                          </div>
                        </th>
                        <td className="text-center text-xs text-muted-foreground">{unitaBreve(v.unita)}</td>
                        <td className="font-medium">{v.vendita != null ? formatPrezzoUnitario(v.vendita) : "—"}</td>
                        <td>{v.costo != null ? formatPrezzoUnitario(v.costo) : "—"}</td>
                        <td className="bg-blue-50/60 dark:bg-blue-950/25">
                          <Input value={valore} disabled={!puoScrivere || salva.isPending}
                            onChange={e => { setBase(base ?? dati.data?.prezzi ?? []); setModifiche(m => ({ ...m, [v.id]: e.target.value })); }}
                            inputMode="decimal" placeholder="—"
                            aria-label={tr("Prezzo di {nomeDitta} per {nome}", { nomeDitta, nome: v.nome })}
                            aria-invalid={sbagliato}
                            className={`ml-auto h-8 w-[6.75rem] min-w-[6.25rem] px-2 text-right text-[13px] font-semibold tabular-nums disabled:opacity-100 ${sbagliato ? "border-destructive" : cambiato ? "border-primary bg-background" : ""}`} />
                        </td>
                        <td className="text-xs text-muted-foreground">
                          {sbagliato ? <span className="text-destructive">{tr("Numero non valido")}</span> : scarto == null ? "—" :
                            <span className={scarto > 0 ? "text-amber-700 dark:text-amber-400" : ""}>{scarto > 0 ? "+" : ""}{scarto.toLocaleString(intlCampo())}%</span>}
                        </td>
                        {canViewMargins && <>
                          <td className={`font-semibold ${tinta}`}>{margine ? formatPrezzoUnitario(margine.euro) : "—"}</td>
                          <td className={tinta}>{margine ? <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${margine.euro < 0 ? "bg-red-500/10" : margine.euro > 0 ? "bg-emerald-500/10" : ""}`}>{margine.percentuale.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%</span> : "—"}</td>
                        </>}
                        <td className="text-xs text-muted-foreground">{cambiato ? numero == null ? "—" : data(validoDal) : data(pv?.principale?.valid_from ?? null) || "—"}</td>
                        <td className="text-left text-xs text-muted-foreground">
                          {v.subappaltatore_id || v.external_team_id ? tr("Solo ditta") : tr("Aziendale")}
                          {!!pv?.altri.length && <Badge variant="outline" className="ml-1" title={pv.altri.map(a => `${a.nome}: ${formatPrezzoUnitario(a.costo)}`).join(" · ")}>+{pv.altri.length}</Badge>}
                        </td>
                        <td className="max-w-48 truncate text-left text-xs text-muted-foreground" title={v.capitolo ?? ""}>{v.capitolo || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
            {!visibili.length && <p className="px-3 py-4 text-sm text-muted-foreground">{tr("Nessuna voce con questi filtri.")}</p>}
          </div>
          <p className="text-xs text-muted-foreground">
            {tr("Prezzi unitari IVA esclusa. Δ costo confronta il prezzo della ditta con il costo aziendale.")}
            {canViewMargins && " " + tr("Margine lordo = vendita meno prezzo della ditta. La percentuale è sulla vendita.")}
          </p>
        </div>
      )}

      {puoScrivere && (Object.keys(modifiche).length > 0) && (
        <div className="sticky bottom-2 z-40 flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 shadow-sm">
          <span className="text-sm">{daSalvare.length} {daSalvare.length === 1 ? tr("prezzo cambiato") : tr("prezzi cambiati")}</span>
          <span className="flex items-center gap-2 sm:ml-auto">
            <Label htmlFor="listino-valido-dal" className="text-xs text-muted-foreground">{tr("Valgono dal")}</Label>
            <Input disabled={salva.isPending} id="listino-valido-dal" type="date" value={validoDal} onChange={(e) => setValidoDal(e.target.value || oggi)} className="h-8 w-auto" />
          </span>
          <Button size="sm" variant="ghost" disabled={salva.isPending} onClick={() => { setBase(null); setModifiche({}); void dati.refetch(); }}>{tr("Annulla")}</Button>
          <Button size="sm" disabled={salva.isPending || errori.length > 0 || daSalvare.length === 0} onClick={() => salva.mutate()}>
            {salva.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{tr("Salva il listino")}
          </Button>
        </div>
      )}

      {caricaFile && (
        <ImportaListinoDittaDialog prezzi={perVoce} companyId={companyId} anagraficaId={anagraficaId} nomeDitta={nomeDitta} voci={voci} validoDal={validoDal}
          onChiudi={() => setCaricaFile(false)}
          onFatto={() => {
            setCaricaFile(false); setMacro(""); setCerca(""); setStato(""); setChiusi(new Set());
            invalidateAllTariffe(qc);
          }} />
      )}
      {inModifica && puoScrivere && (
        <Suspense fallback={<p role="status">{tr("Apertura della voce…")}</p>}>
          <ModificaVoceDitta voce={inModifica} companyId={companyId} onClose={() => setInModifica(null)}
            onSaved={() => { invalidateAllTariffe(qc); setMacro(""); setCerca(""); setChiusi(new Set()); }} />
        </Suspense>
      )}
      {voceNuova && (
        <VoceSuaDialog iniziale={macro} anagraficaId={anagraficaId} nomeDitta={nomeDitta} validoDal={validoDal}
          onChiudi={() => setVoceNuova(false)}
          onCreata={() => { setVoceNuova(false); setMacro(""); setCerca(""); setStato(""); setChiusi(new Set()); invalidateAllTariffe(qc); }} />
      )}
    </div>
  );
}

/** Una voce che ha solo questa ditta (il «punto luce» dell'elettricista): nasce nel listino aziendale, sua, col suo prezzo. */
function VoceSuaDialog({ iniziale, anagraficaId, nomeDitta, validoDal, onChiudi, onCreata }: {
  iniziale: string; anagraficaId: string; nomeDitta: string; validoDal: string; onChiudi: () => void; onCreata: () => void;
}) {
  const t = useT();
  const [nome, setNome] = useState("");
  const [unita, setUnita] = useState<(typeof UNITA_VOCE_NUOVA)[number]["valore"]>("mq");
  const [prezzo, setPrezzo] = useState("");
  const costo = prezzo.trim() ? parseAssignmentAmount(prezzo, 4) : null;
  const [gruppo, setGruppo] = useState(iniziale);
  const [vendita, setVendita] = useState("");
  const [interno, setInterno] = useState("");
  const pv = vendita.trim() ? parseAssignmentAmount(vendita, 4) : null;
  const ci = interno.trim() ? parseAssignmentAmount(interno, 4) : null;
  const errore = (vendita.trim() && !pv) || (interno.trim() && !ci)
    ? t("Inserisci importi positivi o lascia vuoti i campi facoltativi.")
    : !nome.trim() ? t("Scrivi il nome della voce.") : costo == null ? t("Scrivi un prezzo valido.") : null;

  const crea = useMutation({
    mutationFn: async () => {
      if (errore || costo == null) throw new Error(errore ?? "Dati mancanti.");
      const u = unitaPerListino(unita);
      if (!u) throw new Error("Unità di misura non valida");
      const { error } = await db.rpc("listino_ditta_salva", {
        p_subappaltatore: anagraficaId, p_valido_dal: validoDal,
        p_righe: [{ tariffa_id: crypto.randomUUID(), costo, atteso: null,
          nuova: { nome: nome.trim(), ...u, gruppo: gruppo || gruppoLavorazione({ nome, tipo: "manodopera" }), prezzo_vendita: pv, costo_aziendale: ci } }],
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Voce aggiunta al listino di {nomeDitta}.", { nomeDitta: String(nomeDitta ?? "") })); onCreata(); },
    onError: (e: Error) => toast.error(e.message || t("Voce non creata.")),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !crea.isPending && onChiudi()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Voce di {nomeDitta}", { nomeDitta: String(nomeDitta ?? "") })}</DialogTitle>
          <DialogDescription>{t("Una lavorazione che ha solo questa ditta. Si propone solo per lei, mai per le altre.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="voce-sua-nome">{t("Nome")}</Label>
            <Input id="voce-sua-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Es. Punto luce")} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><Label>{t("Unità")}</Label>
              <Select value={unita} onValueChange={(v) => setUnita(v as typeof unita)}>
                <SelectTrigger aria-label={t("Unità di misura")}><SelectValue /></SelectTrigger>
                <SelectContent>{UNITA_VOCE_NUOVA.map((u) => <SelectItem key={u.valore} value={u.valore}>{t(u.nome)}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="voce-sua-prezzo">{t("Prezzo della ditta")}</Label>
              <Input id="voce-sua-prezzo" value={prezzo} onChange={(e) => setPrezzo(e.target.value)} inputMode="decimal" placeholder="0,00" className="text-right" /></div>
          </div>
          <Label className="block">{t("Macro lavorazione")}
            <select className="mt-1 h-10 w-full rounded-md border bg-background px-2" value={gruppo} onChange={e => setGruppo(e.target.value)}>
              <option value="">{t("Automatica dal nome")}</option>
              {GRUPPI_LAVORAZIONE.map(g => <option key={g.id} value={g.id}>{t(g.nome)}</option>)}
            </select>
          </Label>
          <div className="grid grid-cols-2 gap-2">
            <Label>{t("Vendita cliente")}<Input inputMode="decimal" className="mt-1" placeholder={t("Facoltativo")} value={vendita} onChange={e => setVendita(e.target.value)} /></Label>
            <Label>{t("Costo aziendale")}<Input inputMode="decimal" className="mt-1" placeholder={t("Facoltativo")} value={interno} onChange={e => setInterno(e.target.value)} /></Label>
          </div>
          {errore && (nome || prezzo) && <p className="text-xs text-destructive">{errore}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={crea.isPending} onClick={onChiudi}>{t("Annulla")}</Button>
          <Button disabled={!!errore || crea.isPending} onClick={() => crea.mutate()}>{crea.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{t("Aggiungi")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

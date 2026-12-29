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
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileUp, History, Loader2, Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import { unitaPerListino } from "@/lib/subappaltatori/abbinamentoListino";
import { costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { vociListinoPerDitta } from "@/lib/orders/costoDitta";
import { variazioniListino, conPrezzoAtteso, prezziPerVoce, righeDaSalvare, margineConDitta, scartoDalCosto, type PrezzoDitta } from "@/lib/subappaltatori/listinoDitta";
import { oggiInItalia } from "../../../shared/silvio-commessa/date.ts";
import { ImportaListinoDittaDialog } from "./ImportaListinoDittaDialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// Colonne recenti (subappaltatore_id): passiamo dal client non tipizzato come il resto del modulo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface VoceListino {
  id: string; nome: string; codice: string | null; tipo: string; unita: string; costo: number | null; vendita: number | null;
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
  const { canViewCosts, canViewOrderAmounts, canViewMargins, canEditSettingsPricing, solaLettura } = usePermissions();
  const vedeVendita = canViewOrderAmounts !== false;
  const puoScrivere = !consultazione && canViewCosts && canEditSettingsPricing && !solaLettura;
  const qc = useQueryClient();
  const oggi = oggiInItalia();

  const chiave = ["listino-ditta", companyId, anagraficaId];
  const dati = useQuery({
    queryKey: chiave,
    enabled: canViewCosts && !!companyId && !!anagraficaId,
    queryFn: async () => {
      const [voci, prezzi, squadre] = await Promise.all([
        loadCatalogPages<Record<string, unknown> & { id: string }>((from, to) => db.from("tariffe_aziendali")
          .select("id, nome, codice, tipo, unita, unita_fatturazione, prezzo_costo, costo_interno, costo_default, prezzo_vendita, attivo, external_team_id, subappaltatore_id")
          .eq("company_id", companyId).order("nome").order("id").range(from, to)),
        loadCatalogPages<PrezzoDitta>((from, to) => db.from("tariffa_costi_varianti")
          .select("id, tariffa_id, nome, costo, is_default, attivo, sort_order, valid_from, valid_to, created_at")
          .eq("company_id", companyId).eq("subappaltatore_id", anagraficaId).order("id").range(from, to)),
        db.from("external_teams").select("id").eq("company_id", companyId).eq("subappaltatore_id", anagraficaId),
      ]);
      if (squadre.error) throw squadre.error;
      const tutte: VoceListino[] = voci
        .filter((t) => t.attivo !== false)
        .map((t) => ({
          id: t.id, nome: String(t.nome ?? ""), codice: (t.codice as string | null) ?? null, tipo: String(t.tipo ?? ""),
          unita: unitaTariffa(t as never), costo: costoTariffa(t as never),
          // Lo 0 nel listino vuol dire «mai scritto», come per il costo.
          vendita: Number(t.prezzo_vendita) || null,
          external_team_id: (t.external_team_id as string | null) ?? null, subappaltatore_id: (t.subappaltatore_id as string | null) ?? null,
        }));
      const squadraId = ((squadre.data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
      // Le voci aziendali e quelle di questa ditta; mai le voci proprie delle altre ditte.
      const proprie = vociListinoPerDitta(tutte, { squadraId, anagraficaId });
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
  const [soloConPrezzo, setSoloConPrezzo] = useState(consultazione);
  const [storiaAperta, setStoriaAperta] = useState(false);
  const [voceNuova, setVoceNuova] = useState(false);
  const [caricaFile, setCaricaFile] = useState(false);

  // I prezzi del giorno da cui valgono le modifiche: è lo stesso giorno su cui ragiona listino_ditta_salva.
  const perVoce = useMemo(() => prezziPerVoce(base ?? dati.data?.prezzi ?? [], validoDal), [base, dati.data, validoDal]);
  const { righe: daSalvare, errori } = useMemo(() => righeDaSalvare(modifiche, perVoce), [modifiche, perVoce]);
  const conPrezzo = useMemo(() => [...perVoce.values()].filter((v) => v.principale).length, [perVoce]);
  const storia = useMemo(() => (dati.data?.voci ?? []).flatMap((v) => (perVoce.get(v.id)?.storia ?? []).map((p) => ({ voce: v, p }))), [dati.data, perVoce]);

  const visibili = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return (dati.data?.voci ?? [])
      .filter((v) => !soloConPrezzo || perVoce.get(v.id)?.principale || modifiche[v.id]?.trim())
      .filter((v) => !q || `${v.codice ?? ""} ${v.nome}`.toLowerCase().includes(q))
      // Prima le voci della ditta, poi quelle con un suo prezzo, poi le altre.
      .sort((a, b) => Number(!!b.subappaltatore_id || !!b.external_team_id) - Number(!!a.subappaltatore_id || !!a.external_team_id)
        || Number(!!perVoce.get(b.id)?.principale) - Number(!!perVoce.get(a.id)?.principale)
        || a.nome.localeCompare(b.nome, "it"));
  }, [dati.data, cerca, soloConPrezzo, perVoce, modifiche]);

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
      void qc.invalidateQueries({ queryKey: chiave });
      void qc.invalidateQueries({ queryKey: ["tariffa-costi-varianti", companyId] });
      void qc.invalidateQueries({ queryKey: ["ditte-contratti-commessa", companyId] });
      if (esito) toast.success(esito.chiusi ? tr("Listino di {nomeDitta} salvato: {scritti} prezzi scritti, {chiusi} tolti.", { nomeDitta, scritti: esito.nuovi + esito.corretti, chiusi: esito.chiusi }) : tr("Listino di {nomeDitta} salvato: {scritti} prezzi scritti.", { nomeDitta, scritti: esito.nuovi + esito.corretti }));
    },
    onError: (e: Error) => toast.error(e.message || tr("Salvataggio non riuscito.")),
  });

  if (!canViewCosts) return <p className="text-sm text-muted-foreground">{tr("Il listino della ditta si vede con il permesso sui costi.")}</p>;
  if (dati.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tr("Caricamento del listino…")}</p>;
  if (dati.isError) return <p role="alert" className="text-sm text-destructive">{tr("Listino non disponibile.")} <Button variant="link" className="h-auto p-0" onClick={() => void dati.refetch()}>{tr("Riprova")}</Button></p>;

  const voci = dati.data?.voci ?? [];
  const colonne = vedeVendita ? "sm:grid-cols-[minmax(0,1fr)_4rem_6.5rem_6.5rem_8rem]" : "sm:grid-cols-[minmax(0,1fr)_4rem_6.5rem_8rem]";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {/* Su telefono il testo prende tutta la riga e i pulsanti vanno sotto. */}
        <div className="min-w-[min(100%,20rem)] flex-1">
          <h3 className="text-sm font-semibold">{tr("Listino di {nomeDitta}", { nomeDitta: String(nomeDitta ?? "") })}</h3>
          <p className="text-xs text-muted-foreground">
            {tr("{conPrezzo} voci con un prezzo della ditta su {n}", { conPrezzo, n: voci.length })}{validoDal !== oggi ? ` ${tr("(prezzi al {validoDal})", { validoDal: String(data(validoDal) ?? "") })}` : ""}{tr(". I prezzi valgono per tutte le commesse: li propongono «Ditte e contratti» e «Aggiungi manodopera». I contratti già fatti non cambiano.")}
          </p>
        </div>
        {puoScrivere && (
          <>
            <Button size="sm" variant="outline" disabled={Object.keys(modifiche).length > 0} title={Object.keys(modifiche).length ? tr("Salva prima le modifiche a mano") : undefined}
              onClick={() => setCaricaFile(true)}><FileUp className="mr-1 h-4 w-4" />{tr("Carica listino")}</Button>
            <Button size="sm" variant="outline" onClick={() => setVoceNuova(true)}><Plus className="mr-1 h-4 w-4" />{tr("Aggiungi lavorazione")}</Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca voce o codice")} className="h-9 pl-8" aria-label={tr("Cerca nel listino")} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={soloConPrezzo} onCheckedChange={setSoloConPrezzo} aria-label={tr("Solo le voci con un prezzo della ditta")} />{tr("Solo con prezzo")}
        </label>
        {storia.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setStoriaAperta((x) => !x)}><History className="mr-1 h-4 w-4" />{tr("Prezzi passati ({n})", { n: storia.length })}</Button>
        )}
      </div>

      {puoScrivere && conPrezzo > 0 && !Object.keys(modifiche).length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-primary">{tr("Aggiorna i prezzi")}</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select className="rounded border bg-background p-2" aria-label={tr("Categoria")} value={tipoVariazione} onChange={e => setTipoVariazione(e.target.value)}>
              <option value="">{tr("Tutte le categorie")}</option>
              {Array.from(new Set(voci.map(v=>v.tipo))).filter(Boolean).map(tipo=><option key={tipo} value={tipo}>{tipo}</option>)}
            </select>
            <label className="flex items-center gap-1">
              {daCosto ? tr("Ricarico %") : tr("Variazione") + " %"}
              <Input value={variazione} className="w-24" placeholder={daCosto ? "10" : "+5 / -10"} onChange={e => setVariazione(e.target.value)} />
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={daCosto} onChange={e => setDaCosto(e.target.checked)} />{tr("Costo aziendale")}</label>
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
        <div className="divide-y rounded-md border">
          <div className={`hidden gap-2 bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:grid ${colonne}`}>
            <span>{tr("Voce")}</span><span>U.M.</span>
            {vedeVendita && <span className="text-right" title={tr("Il prezzo a cui la vendiamo al cliente")}>{tr("Prezzo nostro")}</span>}
            <span className="text-right" title={tr("Quanto costa a noi farla")}>{tr("Costo reale")}</span><span className="text-right">{tr("Prezzo della ditta")}</span>
          </div>
          {visibili.map((v) => {
            const pv = perVoce.get(v.id);
            const valore = modifiche[v.id] ?? (pv?.principale ? prezzoInCasella(pv.principale.costo) : "");
            const numero = modifiche[v.id] != null ? parseAssignmentAmount(modifiche[v.id], 4) : pv?.principale?.costo ?? null;
            const scarto = scartoDalCosto(modifiche[v.id]?.trim() === "" ? null : numero, v.costo);
            const margine = vedeVendita && canViewMargins ? margineConDitta(v.vendita, modifiche[v.id]?.trim() === "" ? null : numero) : null;
            const sbagliato = errori.includes(v.id);
            return (
              <div key={v.id} className={`grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-2 px-3 py-1 ${colonne}`}>
                {/* Una voce, una riga (11/11/2026): il nome e, accanto, i suoi contrassegni. */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 sm:flex-nowrap">
                  <p className="min-w-0 truncate text-sm" title={v.nome}>{v.codice && <span className="mr-1 text-xs text-muted-foreground">{v.codice}</span>}{v.nome}</p>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    {(v.subappaltatore_id || v.external_team_id) && <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">{tr("Voce sua")}</Badge>}
                    {pv && pv.altri.length > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal" title={pv.altri.map((a) => `${a.nome}: ${formatCurrency(a.costo)}`).join(" · ")}>
                        +{pv.altri.length} {pv.altri.length === 1 ? tr("altro prezzo") : tr("altri prezzi")}
                      </Badge>
                    )}
                    {pv?.principale?.valid_from && (
                      <span className="text-[10px] text-muted-foreground">{tr("dal {valid_from}", { valid_from: String(data(pv.principale.valid_from) ?? "") })}</span>
                    )}
                    <span className="text-[10px] text-muted-foreground sm:hidden">{[
                      unitaBreve(v.unita),
                      vedeVendita && `${tr("Prezzo nostro")} ${v.vendita != null ? formatCurrency(v.vendita) : "—"}`,
                      `${tr("Costo reale")} ${v.costo != null ? formatCurrency(v.costo) : "—"}`,
                    ].filter(Boolean).join(" · ")}</span>
                  </div>
                </div>
                <span className="hidden text-xs text-muted-foreground sm:block">{unitaBreve(v.unita)}</span>
                {vedeVendita && <span className="hidden text-right text-sm tabular-nums sm:block">
                  {v.vendita != null ? formatCurrency(v.vendita) : "—"}
                  {margine != null && <span className={`block text-[10px] ${margine < 0 ? "text-destructive" : "text-muted-foreground"}`}
                    title={tr("Quanto resta a noi se la fa la ditta")}>{tr("Margine")} {margine.toLocaleString(intlCampo())}%</span>}
                </span>}
                <span className="hidden text-right text-sm tabular-nums text-muted-foreground sm:block">{v.costo != null ? formatCurrency(v.costo) : "—"}</span>
                <div className="text-right">
                  <Input
                    value={valore}
                    disabled={!puoScrivere || salva.isPending}
                    onChange={(e) => { setBase(base ?? dati.data?.prezzi ?? []); setModifiche((m) => ({ ...m, [v.id]: e.target.value })); }}
                    inputMode="decimal" placeholder="—"
                    aria-label={tr("Prezzo di {nomeDitta} per {nome}", { nomeDitta: String(nomeDitta ?? ""), nome: String(v.nome ?? "") })}
                    aria-invalid={sbagliato}
                    className={`h-8 text-right tabular-nums ${sbagliato ? "border-destructive" : ""}`}
                  />
                  {sbagliato ? <span className="text-[10px] text-destructive">{tr("Numero non valido")}</span>
                    : scarto != null && <span className={`text-[10px] ${scarto > 0 ? "text-destructive" : "text-muted-foreground"}`}>{scarto > 0 ? "+" : ""}{scarto.toLocaleString(intlCampo())}{tr("% sul costo")}</span>}
                </div>
              </div>
            );
          })}
          {visibili.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{tr("Nessuna voce con questi filtri.")}</p>}
        </div>
      )}

      {puoScrivere && (Object.keys(modifiche).length > 0) && (
        <div className="sticky bottom-2 flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 shadow-sm">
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
            setCaricaFile(false);
            void qc.invalidateQueries({ queryKey: chiave });
            void qc.invalidateQueries({ queryKey: ["tariffa-costi-varianti", companyId] });
            void qc.invalidateQueries({ queryKey: ["ditte-contratti-commessa", companyId] });
            void qc.invalidateQueries({ queryKey: ["tariffe-manodopera", companyId] });
            void qc.invalidateQueries({ queryKey: ["listino-manodopera-voci", companyId] });
          }} />
      )}
      {voceNuova && (
        <VoceSuaDialog anagraficaId={anagraficaId} nomeDitta={nomeDitta} validoDal={validoDal}
          onChiudi={() => setVoceNuova(false)}
          onCreata={() => { setVoceNuova(false); void qc.invalidateQueries({ queryKey: chiave }); void qc.invalidateQueries({ queryKey: ["tariffe-manodopera", companyId] }); void qc.invalidateQueries({ queryKey: ["listino-manodopera-voci", companyId] }); }} />
      )}
    </div>
  );
}

/** Una voce che ha solo questa ditta (il «punto luce» dell'elettricista): nasce nel listino aziendale, sua, col suo prezzo. */
function VoceSuaDialog({ anagraficaId, nomeDitta, validoDal, onChiudi, onCreata }: {
  anagraficaId: string; nomeDitta: string; validoDal: string; onChiudi: () => void; onCreata: () => void;
}) {
  const t = useT();
  const [nome, setNome] = useState("");
  const [unita, setUnita] = useState<(typeof UNITA_VOCE_NUOVA)[number]["valore"]>("mq");
  const [prezzo, setPrezzo] = useState("");
  const costo = prezzo.trim() ? parseAssignmentAmount(prezzo, 4) : null;
  const errore = !nome.trim() ? t("Scrivi il nome della voce.") : costo == null ? t("Scrivi un prezzo valido.") : null;

  const crea = useMutation({
    mutationFn: async () => {
      if (errore || costo == null) throw new Error(errore ?? "Dati mancanti.");
      const u = unitaPerListino(unita);
      if (!u) throw new Error("Unità di misura non valida");
      const { error } = await db.rpc("listino_ditta_salva", {
        p_subappaltatore: anagraficaId, p_valido_dal: validoDal,
        p_righe: [{ tariffa_id: crypto.randomUUID(), costo, atteso: null,
          nuova: { nome: nome.trim(), ...u } }],
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Voce aggiunta al listino di {nomeDitta}.", { nomeDitta: String(nomeDitta ?? "") })); onCreata(); },
    onError: (e: Error) => toast.error(e.message || t("Voce non creata.")),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !crea.isPending && onChiudi()}>
      <DialogContent className="sm:max-w-md">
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

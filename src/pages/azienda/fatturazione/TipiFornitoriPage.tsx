import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCheck, Loader2, Search, Sparkles, Users } from "lucide-react";
import { TabellaCommessa } from "@/components/orders/TabellaCommessa";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  INFO_TIPO_FORNITORE,
  TIPI_FORNITORE,
  isTipoFornitore,
  proponiTipo,
  type PropostaTipo,
  type TipoFornitore,
} from "@/lib/fornitori/tipiFornitore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

/**
 * Tipi dei fornitori: ogni cedente delle fatture ricevute, col tipo proposto e il
 * perché. Il tipo decide se le sue fatture vanno su una commessa (materiali,
 * subappalto, noli) o nelle spese generali (TIM, luce, affitto, banca).
 * Confermare crea la scheda in anagrafica se manca e ci collega le fatture.
 */

export interface Cedente {
  chiave: string;
  piva: string | null;
  cf: string | null;
  nome: string | null;
  fatture: number;
  imponibile: number | null;
  ultima: string | null;
  fornitore_id: string | null;
  fornitore_nome: string | null;
  fornitore_tipo: string | null;
  fornitore_categoria: string | null;
  subappaltatore_id: string | null;
  reverse_charge_edile: boolean | null;
  categorie: string[] | null;
}

type Vista = "da_fare" | "fatti" | "tutti";

const DOVE_VA = { si: "Su una commessa", no: "Spese generali", a_scelta: "Fattura per fattura" } as const;

export function propostaPerCedente(c: Cedente): PropostaTipo | null {
  return proponiTipo({
    nome: c.nome,
    traISubappaltatori: !!c.subappaltatore_id,
    reverseChargeEdile: !!c.reverse_charge_edile,
    categoriaScheda: c.fornitore_categoria,
    categorieFatture: c.categorie ?? [],
  });
}

/** Il tipo salvato sulla scheda, se c'è. */
const tipoSalvato = (c: Cedente): TipoFornitore | null => (isTipoFornitore(c.fornitore_tipo) ? c.fornitore_tipo : null);

/**
 * Salva il tipo di un cedente: aggiorna la scheda o la crea, poi ci collega le sue
 * fatture ancora senza fornitore (collega_fornitore_ricevute, che le registra).
 */
async function salvaTipo(companyId: string, c: Cedente, tipo: TipoFornitore): Promise<void> {
  const db = supabase as any;
  const subappaltatore = tipo === "subappalto" ? c.subappaltatore_id : null;
  let supplierId = c.fornitore_id;
  // Senza codici l'anagrafica si riconosce dal nome: un fornitore che c'è già non si crea due volte.
  if (!supplierId && !c.piva && !c.cf && c.nome?.trim()) {
    const { data: omonimi, error } = await db.from("suppliers").select("id").eq("company_id", companyId).ilike("name", c.nome.trim().replace(/[\\%_]/g, "\\$&")).limit(2);
    if (error) throw error;
    if ((omonimi ?? []).length === 1) supplierId = String(omonimi[0].id);
    else if ((omonimi ?? []).length > 1) throw new Error(`Ci sono più fornitori chiamati «${c.nome.trim()}»: uniscili prima da Anagrafica fornitori.`);
  }
  if (supplierId) {
    const { error } = await db.from("suppliers")
      .update({ tipo, ...(subappaltatore ? { subappaltatore_id: subappaltatore } : {}) })
      .eq("id", supplierId).eq("company_id", companyId);
    if (error) throw error;
  } else {
    const { data: nuovo, error } = await db.from("suppliers").insert({
      company_id: companyId,
      name: (c.nome || "Fornitore").trim(),
      vat_number: c.piva || null,
      fiscal_code: c.cf || null,
      tipo,
      subappaltatore_id: subappaltatore,
    }).select("id").single();
    if (error) {
      if (error.code === "42501") throw new Error("Non hai il permesso di aggiungere fornitori: chiedi all'amministratore.");
      throw error;
    }
    supplierId = String(nuovo.id);
  }
  // Le sue fatture ancora senza fornitore si collegano alla scheda (anche quando la
  // scheda c'era già ma nessuno le aveva collegate).
  // Chi non ha codici si riconosce dal nome, come nell'elenco: solo le fatture senza codice, non un omonimo con la P.IVA.
  const codice = c.piva || c.cf;
  const base = db.from("fatture_ricevute").select("id, cedente_piva, cedente_cf").eq("company_id", companyId).is("fornitore_id", null);
  const { data: trovate, error: e2 } = await (codice
    ? base.eq(c.piva ? "cedente_piva" : "cedente_cf", codice)
    : base.ilike("cedente_ragione_sociale", (c.nome ?? "").trim().replace(/[\\%_]/g, "\\$&"))).limit(500);
  if (e2) throw e2;
  const fatture = ((trovate ?? []) as Array<{ id: string; cedente_piva: string | null; cedente_cf: string | null }>)
    .filter((f) => codice || (!f.cedente_piva?.trim() && !f.cedente_cf?.trim()));
  const ids = ((fatture ?? []) as Array<{ id: string }>).map((f) => f.id);
  if (ids.length) {
    const { error: e3 } = await db.rpc("collega_fornitore_ricevute", { p_company_id: companyId, p_invoice_ids: ids, p_supplier_id: supplierId });
    if (e3) throw e3;
  }
}

export default function TipiFornitoriPage() {
  const tr = useT();
  const telefono = useIsMobile();
  const companyId = useEffectiveCompanyId();
  const permessi = usePermissions();
  const queryClient = useQueryClient();
  const [vistaScelta, setVista] = useState<Vista | null>(null);
  const [filtroTipo, setFiltroTipo] = useState<string>("all");
  const [cerca, setCerca] = useState("");
  // La scelta di chi guarda, prima di salvare (altrimenti vale la proposta).
  const [scelte, setScelte] = useState<Record<string, TipoFornitore>>({});
  const [selezionati, setSelezionati] = useState<Set<string>>(new Set());
  const [avanzamento, setAvanzamento] = useState<{ fatti: number; totale: number } | null>(null);

  const { data: cedenti = [], isLoading, error } = useQuery({
    queryKey: ["cedenti-fatture-ricevute", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("cedenti_fatture_ricevute", { p_company_id: companyId });
      if (error) throw error;
      return (data ?? []) as Cedente[];
    },
  });

  const righe = useMemo(() => cedenti.map((c) => {
    const proposta = propostaPerCedente(c);
    const salvato = tipoSalvato(c);
    return { c, proposta, salvato, scelto: scelte[c.chiave] ?? salvato ?? proposta?.tipo ?? null };
  }), [cedenti, scelte]);

  // La spesa per tipo, con quello salvato o, se manca, la proposta.
  const perTipo = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of righe) {
      const k = r.salvato ?? "__da_fare";
      m.set(k, (m.get(k) ?? 0) + Number(r.c.imponibile ?? 0));
    }
    return m;
  }, [righe]);

  const daFare = righe.filter((r) => !r.salvato).length;
  // Con niente da classificare non si atterra su una pagina vuota: si vedono tutti i fornitori.
  const vista: Vista = vistaScelta ?? (daFare > 0 ? "da_fare" : "tutti");
  const numeroPerTipo = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of righe) if (r.salvato) m.set(r.salvato, (m.get(r.salvato) ?? 0) + 1);
    return m;
  }, [righe]);

  const visibili = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return righe.filter((r) => {
      if (vista === "da_fare" && r.salvato) return false;
      if (vista === "fatti" && !r.salvato) return false;
      if (filtroTipo !== "all" && r.scelto !== filtroTipo) return false;
      if (q && !`${r.c.nome ?? ""} ${r.c.piva ?? ""} ${r.c.fornitore_nome ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    // Prima chi pesa di più: è lì che un tipo sbagliato sposta davvero i conti.
    }).sort((a, b) => Number(b.c.imponibile ?? 0) - Number(a.c.imponibile ?? 0));
  }, [righe, vista, filtroTipo, cerca]);

  const proposteSicure = righe.filter((r) => !r.salvato && r.proposta?.sicurezza === "certa");

  const salva = useMutation({
    mutationFn: async (lista: Array<{ c: Cedente; tipo: TipoFornitore }>) => {
      let fatti = 0;
      const errori: string[] = [];
      setAvanzamento({ fatti: 0, totale: lista.length });
      for (const { c, tipo } of lista) {
        try {
          await salvaTipo(companyId!, c, tipo);
        } catch (e) {
          errori.push(`${c.nome}: ${messaggioErrore(e)}`);
          // Senza permesso è inutile continuare: ogni riga darebbe lo stesso errore.
          if (/permesso/i.test(String(e instanceof Error ? e.message : e))) break;
        }
        fatti += 1;
        setAvanzamento({ fatti, totale: lista.length });
      }
      return { fatti, errori };
    },
    onSuccess: ({ fatti, errori }) => {
      setAvanzamento(null);
      setSelezionati(new Set());
      setScelte({});
      queryClient.invalidateQueries({ queryKey: ["cedenti-fatture-ricevute"] });
      queryClient.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      queryClient.invalidateQueries({ queryKey: ["fattura-ricevuta-riepilogo"] });
      queryClient.invalidateQueries({ queryKey: ["fatture-ricevute-tipi-fornitori"] });
      if (errori.length) {
        toast.error(tr("{fatti} salvati, {n} non riusciti", { fatti: fatti - errori.length, n: errori.length }), { description: errori.slice(0, 3).join(" · ") });
      } else {
        toast.success(fatti === 1 ? tr("Tipo salvato") : tr("{fatti} fornitori sistemati", { fatti: String(fatti ?? "") }));
      }
    },
    onError: (e: Error) => { setAvanzamento(null); toast.error(tr("Non riuscito"), { description: tr(e.message) }); },
  });

  const salvaSelezionati = () => {
    const lista = righe.filter((r) => selezionati.has(r.c.chiave) && r.scelto).map((r) => ({ c: r.c, tipo: r.scelto! }));
    if (lista.length) salva.mutate(lista);
  };

  const tutteSelezionate = visibili.length > 0 && visibili.every((r) => selezionati.has(r.c.chiave));

  return (
    <div className="space-y-5 max-md:space-y-3">
      {telefono && <TestataScheda titolo={tr("Tipi dei fornitori")} icona={Users}
        altre={permessi.canViewSettingsSuppliers ? [{ etichetta: tr("Anagrafica fornitori"), icona: Users, href: "/azienda/impostazioni/fornitori" }] : []} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {telefono ? null : <div>
          <Link to="/azienda/documenti/fatture-ricevute" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> {tr("Fatture ricevute")}
          </Link>
          <h1 className="text-2xl font-bold max-sm:text-lg">{tr("Tipi dei fornitori")}</h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            {tr("Il tipo decide dove va il costo: le fatture di materiali, subappalti e noli vanno su una commessa, quelle di telefonia, luce, affitto o banca nelle spese generali.")}
          </p>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
        {permessi.canViewSettingsSuppliers && !telefono && (
          <Button variant="outline" asChild>
            <Link to="/azienda/impostazioni/fornitori"><Users className="mr-2 h-4 w-4" />{tr("Anagrafica fornitori")}</Link>
          </Button>
        )}
        {proposteSicure.length > 0 && (
          <Button
            onClick={() => salva.mutate(proposteSicure.map((r) => ({ c: r.c, tipo: r.proposta!.tipo })))}
            disabled={salva.isPending}
            title={tr("Le proposte sicure: subappaltatori in elenco, reverse charge edile, nomi noti (TIM, Enel, banche…)")}
          >
            {salva.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCheck className="h-4 w-4 mr-2" />}
            {tr("Conferma le proposte sicure ({n})", { n: proposteSicure.length })}
          </Button>
        )}
        </div>
      </div>

      {/* Spesa per tipo: si vede subito quanto pesa ogni famiglia. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {TIPI_FORNITORE.filter((t) => (perTipo.get(t) ?? 0) !== 0).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => { setFiltroTipo(filtroTipo === t ? "all" : t); setVista("tutti"); }}
            className={`rounded-lg border p-2.5 text-left transition-colors hover:bg-muted/50 ${filtroTipo === t ? "border-primary bg-primary/5" : ""}`}
          >
            <p className="text-xs text-muted-foreground">{INFO_TIPO_FORNITORE[t].etichetta} · {numeroPerTipo.get(t) ?? 0}</p>
            <p className="text-sm font-semibold tabular-nums">{formatCurrency(perTipo.get(t) ?? 0)}</p>
          </button>
        ))}
        {daFare > 0 && <button
          type="button"
          onClick={() => { setVista("da_fare"); setFiltroTipo("all"); }}
          className={`rounded-lg border border-dashed p-2.5 text-left hover:bg-muted/50 ${vista === "da_fare" && filtroTipo === "all" ? "border-primary bg-primary/5" : ""}`}
        >
          <p className="text-xs text-muted-foreground">{tr("Da classificare · {daFare}", { daFare: String(daFare ?? "") })}</p>
          <p className="text-sm font-semibold tabular-nums">{formatCurrency(perTipo.get("__da_fare") ?? 0)}</p>
        </button>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border p-0.5 text-sm">
          {([["tutti", tr("Tutti ({n})", { n: righe.length })], ["fatti", tr("Classificati ({n})", { n: righe.length - daFare })], ...(daFare > 0 ? [["da_fare", tr("Da classificare ({n})", { n: daFare })] as const] : [])] as const).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setVista(v)}
              className={`rounded px-2.5 py-1 ${vista === v ? "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/40" : "hover:bg-muted"}`}>{l}</button>
          ))}
        </div>
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca nome o partita IVA")} className="h-9 pl-8" />
        </div>
        {selezionati.size > 0 && (
          <Button size="sm" onClick={salvaSelezionati} disabled={salva.isPending}>{tr("Salva i {size} selezionati", { size: String(selezionati.size ?? "") })}</Button>
        )}
        {avanzamento && <span className="text-xs text-muted-foreground">{tr("Salvo {fatti} di {totale}…", { fatti: String(avanzamento.fatti ?? ""), totale: String(avanzamento.totale ?? "") })}</span>}
      </div>

      {error ? (
        <p className="text-sm text-destructive">{tr("Non riesco a leggere i fornitori: {message}", { message: String((error as Error).message ?? "") })}</p>
      ) : isLoading ? (
        <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : visibili.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
          {righe.length === 0 ? tr("Nessun fornitore: arrivano con le fatture ricevute.") : tr("Nessun fornitore con questi filtri.")}
        </CardContent></Card>
      ) : (
        <div className="rounded-lg border bg-background p-2">
          <TabellaCommessa etichetta={tr("Fornitori")} righe={visibili.slice(0, 300)} chiave={(r) => r.c.chiave} colonne={[
            { titolo: tr("Seleziona"), intestazione: (
              <Checkbox aria-label={tr("Seleziona tutti quelli visibili")} checked={tutteSelezionate}
                onCheckedChange={(v) => setSelezionati(v ? new Set(visibili.map((r) => r.c.chiave)) : new Set())} />
            ), cella: ({ c }) => (
              <Checkbox aria-label={tr("Seleziona {nome}", { nome: String((c.nome ?? c.piva) ?? "") })} checked={selezionati.has(c.chiave)}
                onCheckedChange={(v) => setSelezionati((p) => { const n = new Set(p); if (v) n.add(c.chiave); else n.delete(c.chiave); return n; })} />
            ) },
            { titolo: tr("Fornitore"), principale: true, cella: ({ c }) => (
              <Link to={`/azienda/documenti/fatture-ricevute?cerca=${encodeURIComponent(c.piva || c.cf || c.nome || "")}`} title={tr("Le fatture di {nome}", { nome: c.nome ?? tr("questo fornitore") })}
                className="block max-w-[320px] truncate font-medium underline-offset-2 hover:underline">{c.nome || tr("Senza nome")}</Link>
            ) },
            { titolo: "P.IVA", cella: ({ c }) => (c.piva || c.cf
              ? <span className="whitespace-nowrap text-xs">{c.piva || c.cf}</span>
              : <span className="whitespace-nowrap text-xs text-amber-700 dark:text-amber-400">{tr("Senza partita IVA")}</span>) },
            { titolo: tr("Anagrafica"), cella: ({ c }) => (c.fornitore_id ? (
              permessi.canViewSettingsSuppliers
                ? <Link to={`/azienda/impostazioni/fornitori?tab=operativo&fornitore=${c.fornitore_id}`} title={c.fornitore_nome ?? undefined} className="whitespace-nowrap text-xs underline-offset-2 hover:underline">{tr("In anagrafica")}</Link>
                : <span className="whitespace-nowrap text-xs" title={c.fornitore_nome ?? undefined}>{tr("In anagrafica")}</span>
            ) : <span className="whitespace-nowrap text-xs text-amber-700 dark:text-amber-400" title={tr("Si aggiunge salvando il tipo")}>{tr("Da aggiungere")}</span>) },
            { titolo: tr("Fatture"), destra: true, cella: ({ c }) => <span title={c.ultima ? tr("Ultima {ultima}", { ultima: formatDateShort(c.ultima) }) : undefined}>{c.fatture}</span> },
            { titolo: tr("Imponibile"), destra: true, cella: ({ c }) => <span className="whitespace-nowrap">{formatCurrency(Number(c.imponibile ?? 0))}</span> },
            { titolo: tr("Il costo va"), cella: ({ scelto }) => <span className="whitespace-nowrap text-xs text-muted-foreground">{scelto ? tr(DOVE_VA[INFO_TIPO_FORNITORE[scelto].commessa]) : "—"}</span> },
            { titolo: tr("Tipo"), cella: ({ c, proposta, salvato, scelto }) => (
              <div className="flex items-center gap-1.5">
                <Select value={scelto ?? "none"} onValueChange={(v) => isTipoFornitore(v) && setScelte((p) => ({ ...p, [c.chiave]: v }))}>
                  <SelectTrigger className="h-8 w-52 text-left text-xs" aria-label={tr("Tipo di {nome}", { nome: String((c.nome ?? c.piva) ?? "") })}><SelectValue placeholder={tr("Scegli il tipo")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" disabled>{tr("Scegli il tipo")}</SelectItem>
                    {TIPI_FORNITORE.map((t) => <SelectItem key={t} value={t}>{tr(INFO_TIPO_FORNITORE[t].etichetta)}</SelectItem>)}
                  </SelectContent>
                </Select>
                {/* La proposta si legge passando il mouse: la riga resta una sola. */}
                <span className="flex h-8 w-4 shrink-0 items-center justify-center">
                  {!salvato && proposta && scelto === proposta.tipo && (
                    <span title={`${proposta.sicurezza === "certa" ? tr("Proposta sicura") : tr("Proposta")}: ${proposta.motivo.toLowerCase()}`}>
                      <Sparkles className={`h-3.5 w-3.5 ${proposta.sicurezza === "certa" ? "text-emerald-600" : "text-muted-foreground"}`} aria-hidden="true" />
                    </span>
                  )}
                </span>
                <span className="flex w-14 shrink-0 justify-end">
                  {scelto && scelto !== salvato ? (
                    <Button size="sm" variant="outline" className="h-8 w-full px-2 text-xs" disabled={salva.isPending} onClick={() => salva.mutate([{ c, tipo: scelto }])}>{tr("Salva")}</Button>
                  ) : salvato ? <Check className="h-4 w-4 text-emerald-600" aria-label={tr("Salvato")} /> : null}
                </span>
              </div>
            ) },
          ]} />
          {visibili.length > 300 && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">{tr("Ne vedi 300 su {n}: cerca o filtra per tipo per trovare gli altri.", { n: visibili.length })}</p>
          )}
        </div>
      )}
    </div>
  );
}

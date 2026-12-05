import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Ruler, CheckCircle2, AlertTriangle, Pencil, Settings2, Loader2 } from "lucide-react";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { bomConfirmMeasurements } from "@/lib/authorization/bomCommands";
import { useBomAuthorization } from "@/hooks/useBomAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import { confermaMisure, impostaSfridoRiga, salvaImpostazioniMisure, salvaMisureRiga } from "@/lib/api/surveys";
import {
  formaDellaRiga, misureInTesto, NOME_ASSE, NOME_TIPO_MISURA, numeroMisura, scartoDellaRiga, valoreAsse,
  type AsseMisura, type FormaMisura, type TipoMisura,
} from "@/lib/surveys/misureRilievo";
import { OfficeSelect } from "./OfficeSelect";
import { chiaveMisureAcquisto, fornituraDaVerificare } from "@/lib/orders/materialProcurement";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * OrderMeasureControl — "Controllo misure" della commessa.
 *
 * Solo gli articoli su misura (measure_status valorizzato): provvisoria, rilevata e da
 * ordinare, una accanto all'altra. Da rilevare → rilevata → confermata, una per una o
 * tutte insieme, per chi può validare i materiali. Alla conferma nasce la misura che legge
 * il fornitore, col gioco di posa sempre scritto. Commesse senza su misura: non si vede niente.
 */

type MeasureMap = Record<string, number>;
type Variance = Record<string, { prev: number | null; def: number | null; delta: number | null }>;

interface MeasureItem {
  id: string;
  updated_at?:string|null;
  name: string;
  riferimento: string | null;
  quantity: number | null;
  unita_misura: string | null;
  sfrido: number | null;
  purchase_price: number | null;
  costo_stimato_iniziale: number | null;
  product_code: string | null;
  axis_selections: Record<string, string> | null;
  misure_preventivo: MeasureMap | null;
  misure_rilevate: MeasureMap | null;
  misure_da_ordinare: MeasureMap | null;
  measure_status: "da_rilevare" | "rilevato" | "confermato" | null;
  measure_variance: Variance | null;
  misura_tipo: TipoMisura | null;
  misura_forma: FormaMisura | null;
  gioco_posa_mm: number | null;
}

const COLONNE =
  "id, updated_at, name, riferimento, quantity, unita_misura, sfrido, purchase_price, costo_stimato_iniziale, product_code, axis_selections, misure_preventivo, misure_rilevate, misure_da_ordinare, measure_status, measure_variance, misura_tipo, misura_forma, gioco_posa_mm";

const STATUS: Record<string, { label: string; color: string }> = {
  da_rilevare: { label: "Da rilevare", color: "bg-amber-100 text-amber-700 border-amber-300" },
  rilevato: { label: "Rilevata", color: "bg-blue-100 text-blue-700 border-blue-300" },
  confermato: { label: "Confermata", color: "bg-emerald-100 text-emerald-700 border-emerald-300" },
};

const euro = (n: number) => n.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });

function assiDellaForma(forma: FormaMisura): AsseMisura[] {
  if (forma === "LxH") return ["larghezza_mm", "altezza_mm"];
  if (forma === "LxPxH") return ["larghezza_mm", "profondita_mm", "altezza_mm"];
  return ["quantita"];
}

export function OrderMeasureControl({ orderId, onProponiVariante }: { orderId: string; onProponiVariante?: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const { canValidateBom, canEditOrders, canViewCosts, solaLettura } = usePermissions();
  const authorization=useBomAuthorization();
  const puoConfermare = canValidateBom && !solaLettura && authorization.confirmMeasurements;
  const puoScrivere = (canEditOrders || canValidateBom) && !solaLettura && authorization.editMeasurements;

  const [editing, setEditing] = useState<MeasureItem | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [tipo, setTipo] = useState<TipoMisura | "">("");
  const [selezione, setSelezione] = useState<Set<string>>(new Set());
  const [impostazioni, setImpostazioni] = useState<{ gioco: string; soglia: string } | null>(null);
  const [revisione, setRevisione] = useState<{ item: MeasureItem; codice: string; costo: string } | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;

  const { data: loadedItems } = useQuery({
    queryKey: ["order-measure-items", orderId,authorization.hasOverride],
    enabled: !!orderId && authorization.read,
    queryFn: async (): Promise<MeasureItem[]> => {
      const { data, error } = await sb
        .from(authorization.hasOverride?"authorization_bom_order_items":"order_items")
        .select(COLONNE)
        .eq("order_id", orderId)
        .not("measure_status", "is", null)
        .is("diviso_da", null)
        .order("position");
      if (error) throw error;
      return (data ?? []) as MeasureItem[];
    },
  });

  const items=authorization.read?loadedItems:[];
  const { data: regole } = useQuery({
    queryKey: ["misure-impostazioni", companyId],
    enabled: !!companyId && !!items?.length,
    queryFn: async () => {
      const { data } = await sb
        .from("company_fasi_settings")
        .select("misure_gioco_posa_mm, misure_soglia_scarto_mm")
        .eq("company_id", companyId)
        .maybeSingle();
      return {
        gioco: Number(data?.misure_gioco_posa_mm ?? 0),
        soglia: Number(data?.misure_soglia_scarto_mm ?? 5),
      };
    },
  });
  const gioco = regole?.gioco ?? 0;
  const soglia = regole?.soglia ?? 5;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["order-measure-items", orderId] });
    refreshMaterialQueries(qc);
  };

  const revisioneCosto = useMutation({
    mutationFn: async (p: NonNullable<typeof revisione>) => {
      const chiave = chiaveMisureAcquisto(p.item.misure_da_ordinare);
      const costo = Math.round((numeroMisura(p.costo) ?? 0) * 100) / 100;
      const codice = p.codice.trim();
      if (!chiave || !codice || costo <= 0 || costo >= 1_000_000_000 || !fornituraDaVerificare(p.item)) {
        throw new Error(t("Verifica misure, codice e costo netto d’acquisto."));
      }
      const { data, error } = await supabase.from("order_items").update({
        product_code: codice, purchase_price: costo, prezzo_fonte: "manuale", prezzo_da_definire: false,
        axis_selections: { ...p.item.axis_selections, _misure_listino_verificate: chiave },
      }).eq("id", p.item.id).eq("order_id", orderId).eq("measure_status", "confermato")
        .filter("misure_da_ordinare", "eq", JSON.stringify(p.item.misure_da_ordinare))
        .filter("axis_selections", "eq", JSON.stringify(p.item.axis_selections))
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("La posizione è cambiata. Aggiorna le misure e riprova."));
    },
    onSuccess: () => {
      invalidate();
      setRevisione(null);
      toast.success(t("Prezzo e codice confermati per queste misure"));
    },
    onError: (e) => {
      invalidate();
      toast.error((e as Error).message || t("Dati d’acquisto non salvati"));
    },
  });

  const confirmRows=async(ids:string[],fresh=false)=>{
    if(!authorization.hasOverride)return confermaMisure(orderId,ids);
    let rows=ids.map(id=>({id,version:items?.find(item=>item.id===id)?.updated_at??null}));
    if(fresh){
      const{data,error}=await sb.from("authorization_bom_order_items").select("id,updated_at").eq("order_id",orderId).in("id",ids);
      if(error)throw error;
      if(data?.length!==ids.length)throw Error("Posizione misura non autorizzata.");
      rows=(data as Array<{id:string;updated_at:string|null}>).map(item=>({id:item.id,version:item.updated_at}));
    }
    return bomConfirmMeasurements(orderId,rows);
  };

  const save = useMutation({
    mutationFn: async (p: { item: MeasureItem; def: MeasureMap; confirm: boolean }) => {
      if(!puoScrivere || p.confirm&&!puoConfermare)throw Error("Azione sui materiali non autorizzata.");
      await salvaMisureRiga(p.item.id, p.def, tipo || null, formaDellaRiga(p.item));
      if (p.confirm) await confirmRows([p.item.id],true);
    },
    onSuccess: () => {
      invalidate();
      toast.success(t("Misure aggiornate"));
      setEditing(null);
    },
    onError: (e) => toast.error((e as Error).message || t("Misure non salvate")),
  });

  // isPending arriva dopo il render: il secondo clic di un doppio clic non lo vedrebbe.
  const confermaInCorso = useRef(false);
  const conferma = useMutation({
    mutationFn: (righe: string[]) => { if(!puoConfermare)throw Error("Azione sui materiali non autorizzata.");return confirmRows(righe); },
    onSuccess: (esito) => {
      invalidate();
      setSelezione(new Set());
      toast.success(esito.confermate === 1 ? t("1 misura confermata") : t("{n} misure confermate", { n: esito.confermate }));
      if (esito.scarti.some((s) => s.con_ordine)) {
        toast.warning(t("Una posizione oltre soglia è già in un ordine: il costo non è cambiato, avvisa il fornitore."));
      }
    },
    onError: (e) => toast.error((e as Error).message || t("Misure non confermate")),
    onSettled: () => { confermaInCorso.current = false; },
  });
  const confermaUnaVolta = (righe: string[]) => {
    if (confermaInCorso.current) return;
    confermaInCorso.current = true;
    conferma.mutate(righe);
  };

  const sfrido = useMutation({
    mutationFn: (p: { id: string; valore: number }) => impostaSfridoRiga(p.id, p.valore),
    onSuccess: invalidate,
    onError: (e) => toast.error((e as Error).message || t("Sfrido non salvato")),
  });

  const salvaRegole = useMutation({
    mutationFn: (p: { gioco: number; soglia: number }) => salvaImpostazioniMisure(companyId!, p.gioco, p.soglia),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["misure-impostazioni", companyId] });
      setImpostazioni(null);
      toast.success(t("Gioco di posa e soglia salvati. Valgono dalle prossime conferme."));
    },
    onError: (e) => toast.error((e as Error).message || t("Impostazioni non salvate")),
  });

  if (!items || items.length === 0) return null; // nessun articolo su misura → niente rumore

  const openEdit = (item: MeasureItem) => {
    const base = item.misure_rilevate ?? item.misure_preventivo ?? {};
    setDraft(Object.fromEntries(assiDellaForma(formaDellaRiga(item)).map((a) => {
      const v = valoreAsse(base, a) ?? (a === "quantita" ? item.quantity : null);
      return [a, v != null ? String(v) : ""];
    })));
    setTipo(item.misura_tipo ?? "");
    setEditing(item);
  };

  const pulito = (): MeasureMap =>
    Object.fromEntries(Object.entries(draft).flatMap(([k, v]) => {
      const n = numeroMisura(v);
      return n == null ? [] : [[k, n]];
    }));

  const daConfermare = items.filter((i) => i.measure_status === "rilevato");
  const selezionate = daConfermare.filter((i) => selezione.has(i.id)).map((i) => i.id);
  const oltreSoglia = items.filter((i) => scartoDellaRiga(i.measure_variance, soglia).oltreSoglia);
  const fatte = items.filter((i) => i.measure_status === "confermato").length;
  const assiEdit = editing ? assiDellaForma(formaDellaRiga(editing)) : [];
  const draftCompleto = assiEdit.length > 0 && assiEdit.every((a) => numeroMisura(draft[a]) != null);

  const scegli = (id: string, si: boolean) =>
    setSelezione((s) => {
      const n = new Set(s);
      if (si) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <Card>
      <CardHeader className="space-y-2 max-sm:p-3 max-sm:pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Ruler className="h-4 w-4 text-orange-500" aria-hidden="true" />
            {t("Controllo misure")}
            <span className="text-xs font-normal text-muted-foreground">{t("{fatte} di {totale} confermate", { fatte, totale: items.length })}</span>
          </CardTitle>
          {puoConfermare && daConfermare.length > 0 && (
            <Button
              size="sm"
              className="min-h-11"
              disabled={conferma.isPending}
              onClick={() => confermaUnaVolta(selezionate.length ? selezionate : daConfermare.map((i) => i.id))}
            >
              {conferma.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
              {t((selezionate.length || daConfermare.length) === 1 ? "Conferma {n} misura" : "Conferma {n} misure", { n: selezionate.length || daConfermare.length })}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/50 px-2 py-1.5 text-xs">
          <span>{t("Gioco di posa:")} <strong className="tabular-nums">{gioco} mm</strong> <span className="text-muted-foreground">{t("(tolto dalle misure foro)")}</span></span>
          <span>{t("Soglia scarto:")} <strong className="tabular-nums">{soglia} mm</strong></span>
          {puoConfermare && (
            <Button variant="ghost" size="sm" className="ml-auto h-9 px-2 text-xs" onClick={() => setImpostazioni({ gioco: String(gioco), soglia: String(soglia) })}>
              <Settings2 className="mr-1 h-3.5 w-3.5" /> {t("Cambia")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-2 max-sm:p-3 max-sm:pt-0">
        {items.map((item) => {
          const cfg = STATUS[item.measure_status ?? "da_rilevare"] ?? STATUS.da_rilevare;
          const forma = formaDellaRiga(item);
          const quantitaRiga = forma !== "LxH" && forma !== "LxPxH";
          const unita = item.unita_misura ?? (quantitaRiga ? forma : null);
          const scarto = scartoDellaRiga(item.measure_variance, soglia);
          const cambiate = Object.entries(item.measure_variance ?? {}).filter(([, v]) => v?.delta);
          const costoCambiato = item.costo_stimato_iniziale != null && item.costo_stimato_iniziale !== item.purchase_price;
          const fornituraDaRivedere = fornituraDaVerificare(item);
          return (
            <div key={item.id} className={`rounded-lg border p-3 ${scarto.oltreSoglia ? "border-amber-400 bg-amber-50/40" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  {puoConfermare && item.measure_status === "rilevato" && (
                    <Checkbox
                      className="mt-0.5"
                      aria-label={t("Seleziona {nome}", { nome: item.riferimento || item.name })}
                      checked={selezione.has(item.id)}
                      onCheckedChange={(v) => scegli(item.id, v === true)}
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.riferimento || item.name}</p>
                    {item.riferimento && <p className="truncate text-xs text-muted-foreground">{item.name}</p>}
                  </div>
                </div>
                <Badge variant="outline" className={`shrink-0 text-[10px] ${cfg.color}`}>{t(cfg.label)}</Badge>
              </div>

              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-3">
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-muted-foreground">{t("Provvisoria")}</dt>
                  <dd className="tabular-nums">{misureInTesto(item.misure_preventivo, unita)}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-muted-foreground">{item.misura_tipo ? t("Rilevata ({tipo})", { tipo: t(NOME_TIPO_MISURA[item.misura_tipo].replace("misura ", "")) }) : t("Rilevata")}</dt>
                  <dd className="tabular-nums">{misureInTesto(item.misure_rilevate, unita)}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-muted-foreground">{t("Da ordinare")}</dt>
                  <dd className="font-medium tabular-nums">
                    {misureInTesto(item.misure_da_ordinare, unita)}
                    {Number(item.gioco_posa_mm) > 0 && <span className="ml-1 font-normal text-muted-foreground">{t("gioco {n} mm", { n: Number(item.gioco_posa_mm) })}</span>}
                  </dd>
                </div>
              </dl>

              {cambiate.length > 0 && (
                <p className={`mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] ${scarto.oltreSoglia ? "font-medium text-amber-800" : "text-muted-foreground"}`}>
                  {scarto.oltreSoglia && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  {cambiate.map(([k, v]) => `${NOME_ASSE[k as AsseMisura] ? t(NOME_ASSE[k as AsseMisura]) : k} ${v.delta! > 0 ? "+" : ""}${v.delta}`).join(" · ")}
                  {scarto.oltreSoglia ? ` · ${t("oltre soglia")}` : ""}
                </p>
              )}
              {canViewCosts && costoCambiato && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {t("Costo stimato: {da} → {a}", { da: euro(Number(item.costo_stimato_iniziale)), a: euro(Number(item.purchase_price)) })}
                </p>
              )}

              {fornituraDaRivedere && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-900">
                  {t("Verifica il codice e il costo con il fornitore per le misure confermate.")}
                  {canEditOrders && canViewCosts && !solaLettura && (
                    <Button size="sm" variant="outline" onClick={() => setRevisione({
                      item, codice: item.product_code ?? "", costo: "",
                    })}>{t("Conferma dati d’acquisto")}</Button>
                  )}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {puoScrivere && (
                  <Button size="sm" variant="outline" className="min-h-9 text-xs" onClick={() => openEdit(item)}>
                    <Pencil className="mr-1 h-3 w-3" />
                    {item.misure_rilevate ? t("Modifica misure") : t("Rileva misure")}
                  </Button>
                )}
                {puoConfermare && item.measure_status === "rilevato" && (
                  <Button size="sm" variant="outline" className="min-h-9 text-xs" disabled={conferma.isPending} onClick={() => confermaUnaVolta([item.id])}>
                    <CheckCircle2 className="mr-1 h-3 w-3" /> {t("Conferma")}
                  </Button>
                )}
                {quantitaRiga && (
                  <label className="flex items-center gap-1.5 text-xs">
                    {t("Sfrido %")}
                    <Input
                      key={`${item.id}-${item.sfrido ?? 0}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      className="h-9 w-16 tabular-nums"
                      disabled={!puoScrivere}
                      defaultValue={item.sfrido ?? 0}
                      onBlur={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n !== Number(item.sfrido ?? 0)) sfrido.mutate({ id: item.id, valore: n });
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
          );
        })}

        {oltreSoglia.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <span>
              {oltreSoglia.length === 1 ? t("1 posizione oltre soglia: il prezzo al cliente non cambia da solo.") : t("{n} posizioni oltre soglia: il prezzo al cliente non cambia da solo.", { n: oltreSoglia.length })}
            </span>
            {onProponiVariante && (
              <Button size="sm" variant="outline" className="min-h-9 bg-white text-xs" onClick={onProponiVariante}>
                {t("Proponi una variante")}
              </Button>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={!!revisione} onOpenChange={(o) => !o && !revisioneCosto.isPending && setRevisione(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Dati d’acquisto per le misure definitive")}</DialogTitle>
            <DialogDescription>
              {revisione && `${revisione.item.riferimento || revisione.item.name} · ${misureInTesto(revisione.item.misure_da_ordinare, "pz")}`}
            </DialogDescription>
          </DialogHeader>
          {revisione && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!revisioneCosto.isPending) revisioneCosto.mutate(revisione); }}>
              <div className="space-y-1">
                <Label htmlFor="codice-fornitore-misure">{t("Codice fornitore")}</Label>
                <Input id="codice-fornitore-misure" required value={revisione.codice}
                  onChange={(e) => setRevisione({ ...revisione, codice: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="costo-fornitore-misure">{t("Costo unitario IVA esclusa (€)")}</Label>
                <Input id="costo-fornitore-misure" inputMode="decimal" required value={revisione.costo}
                  onChange={(e) => setRevisione({ ...revisione, costo: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={revisioneCosto.isPending}>{t("Salva dati d’acquisto")}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-sm:p-4">
          <DialogHeader>
            <DialogTitle>{t("Misure definitive — {nome}", { nome: editing?.riferimento || editing?.name || "" })}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {editing && assiEdit.map((asse) => (
              <div key={asse} className="grid grid-cols-[1fr_auto_7rem] items-center gap-2">
                <Label htmlFor={`edit-${asse}`} className="text-sm">{t(NOME_ASSE[asse])}</Label>
                <span className="text-xs tabular-nums text-muted-foreground">{t("prov.: {valore}", { valore: valoreAsse(editing.misure_preventivo, asse) ?? "—" })}</span>
                <Input
                  id={`edit-${asse}`}
                  inputMode="decimal"
                  className="h-11 tabular-nums"
                  value={draft[asse] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [asse]: e.target.value }))}
                  placeholder={asse === "quantita" ? (editing.unita_misura ?? "") : "mm"}
                />
              </div>
            ))}
            {editing && !assiEdit.includes("quantita") && (
              <label className="block text-sm">
                {t("È la misura del")}
                <OfficeSelect label={t("È la misura del")} className="mt-1 h-11" value={tipo} onValueChange={(v) => setTipo(v as TipoMisura | "")}
                  options={[
                    { value: "", label: t("Non specificato") },
                    { value: "foro", label: t("Foro") },
                    { value: "telaio", label: t("Telaio") },
                    { value: "finita", label: t("Prodotto finito") },
                  ]} />
              </label>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => editing && save.mutate({ item: editing, def: pulito(), confirm: false })}
              disabled={save.isPending || !draftCompleto}
            >
              {t("Salva come rilevata")}
            </Button>
            {puoConfermare && (
              <Button
                className="min-h-11"
                onClick={() => editing && save.mutate({ item: editing, def: pulito(), confirm: true })}
                disabled={save.isPending || !draftCompleto}
              >
                {t("Salva e conferma")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!impostazioni} onOpenChange={(o) => !o && setImpostazioni(null)}>
        <DialogContent className="max-sm:p-4">
          <DialogHeader>
            <DialogTitle>{t("Gioco di posa e soglia")}</DialogTitle>
            <DialogDescription>{t("Valgono per tutta l'azienda, dalle prossime conferme.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div>
              <Label htmlFor="misure-gioco">{t("Gioco di posa (mm)")}</Label>
              <Input id="misure-gioco" inputMode="decimal" className="mt-1 h-11" value={impostazioni?.gioco ?? ""} onChange={(e) => setImpostazioni((v) => v && { ...v, gioco: e.target.value })} />
              <p className="mt-1 text-xs text-muted-foreground">{t("Tolto da larghezza e altezza solo quando è stato misurato il foro.")}</p>
            </div>
            <div>
              <Label htmlFor="misure-soglia">{t("Soglia di scarto (mm)")}</Label>
              <Input id="misure-soglia" inputMode="decimal" className="mt-1 h-11" value={impostazioni?.soglia ?? ""} onChange={(e) => setImpostazioni((v) => v && { ...v, soglia: e.target.value })} />
              <p className="mt-1 text-xs text-muted-foreground">{t("Oltre questa differenza la posizione si evidenzia e il costo stimato si ricalcola.")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              className="min-h-11"
              disabled={salvaRegole.isPending || !impostazioni || !Number.isFinite(Number(impostazioni.gioco)) || !Number.isFinite(Number(impostazioni.soglia))}
              onClick={() => impostazioni && salvaRegole.mutate({ gioco: Number(impostazioni.gioco.replace(",", ".")), soglia: Number(impostazioni.soglia.replace(",", ".")) })}
            >
              {t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

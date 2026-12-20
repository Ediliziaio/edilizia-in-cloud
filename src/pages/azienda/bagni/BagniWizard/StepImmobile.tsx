/**
 * StepImmobile — dati dell'immobile + tipo intervento.
 * L'indirizzo dei lavori (via, città, CAP, provincia) sta nel passo Cliente.
 *
 * Campi: tipo immobile, superficie mq,
 * anno e piani, tipo intervento (select) e vincoli/note. Tutti controllati,
 * salvano sul progetto via `onChange`.
 *
 * NB: la tabella `bgn_progetti` non ha una colonna dedicata "vincoli": usiamo
 * il campo generale `note` del progetto per annotare vincoli edilizi/condominiali.
 */
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Home, Calculator, Accessibility, AlertTriangle, ClipboardList, RefreshCw } from "lucide-react";
import { calcRivestimenti } from "@/lib/bagni/calcoli";
import type { BgnProgetto } from "@/types/bagni";
import type { BgnFormPatch } from "./types";
import type { SalesIntervention } from "@/lib/moduli-vendita/areas";
import { InterventoScelto } from "@/components/moduli/InterventoScelto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { ALTEZZA_RIVESTIMENTO_DI_SERIE_M, differenzeLocale, mqRivestimento } from "@/lib/bagni/catenaSopralluogo";
import type { RilievoDelBagno } from "@/lib/bagni/collegamentoBagno";

interface Props {
  form: Partial<BgnProgetto>;
  onChange: <K extends keyof BgnFormPatch>(key: K, value: BgnFormPatch[K]) => void;
  /** L'intervento della libreria, se il preventivo nasce da un modello. */
  model?: SalesIntervention;
  /** Il sopralluogo e la pianta collegati: da lì arrivano superficie, perimetro e altezza del rivestimento. */
  rilievo?: RilievoDelBagno;
}

/** Tipi di intervento tipici per un bagno. */
const TIPI_INTERVENTO = [
  { value: "rifacimento_completo", label: "Rifacimento completo" },
  { value: "rifacimento_parziale", label: "Rifacimento parziale" },
  { value: "nuovo_bagno", label: "Nuovo bagno" },
  { value: "sostituzione_sanitari", label: "Sostituzione sanitari/rubinetteria" },
  { value: "vasca_in_doccia", label: "Trasformazione vasca in doccia" },
  { value: "abbattimento_barriere", label: "Abbattimento barriere architettoniche" },
  { value: "altro", label: "Altro" },
] as const;

/** Tipi di immobile. */
const TIPI_IMMOBILE = [
  { value: "appartamento", label: "Appartamento" },
  { value: "villa", label: "Villa / villetta" },
  { value: "casa_indipendente", label: "Casa indipendente" },
  { value: "ufficio", label: "Ufficio" },
  { value: "negozio", label: "Negozio / commerciale" },
  { value: "capannone", label: "Capannone" },
  { value: "altro", label: "Altro" },
] as const;

/** Coerce numerico controllato: stringa vuota → null, altrimenti numero. */
const toNum = (raw: string): number | null => {
  const t = raw.trim();
  if (t === "") return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/** Come `toNum`, per le colonne intere del DB: con un decimale ogni salvataggio falliva. */
const toInt = (raw: string): number | null => {
  const v = toNum(raw);
  return v == null ? null : Math.trunc(v);
};

export default function StepImmobile({ form, onChange, model, rilievo }: Props) {
  const tr = useT();
  const isMobile = useIsMobile();
  // Calcolatore rivestimenti (puro, nessuno stato): pavimento + pareti dal perimetro × altezza.
  const riv = form.perimetro_ml != null && form.perimetro_ml > 0
    ? calcRivestimenti(form.immobile_superficie_mq ?? 0, form.perimetro_ml, form.altezza_rivestimento_m ?? 2.1)
    : null;
  // Dal sopralluogo: cosa è diverso da quello che c'è scritto qui, e i m² al netto di porte e finestre.
  const diversi = rilievo ? differenzeLocale(form, rilievo.dati) : [];
  const netto = rilievo?.misure && form.perimetro_ml
    ? mqRivestimento(form.perimetro_ml, form.altezza_rivestimento_m ?? ALTEZZA_RIVESTIMENTO_DI_SERIE_M, rilievo.misure.aperture) : null;
  const num = (n: number | null) => (n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }));
  const ETICHETTE_LOCALE = { immobile_superficie_mq: "Superficie", perimetro_ml: "Perimetro", altezza_rivestimento_m: "Altezza rivestimento" } as const;
  const riallinea = () => { for (const d of diversi) onChange(d.campo, d.nelRilievo); };
  return (
    <Card>
      {/* Telefono: colonna con spazi fissi, così il titolo nascosto non lascia un buco in cima. */}
      <CardContent className="p-4 sm:p-5 space-y-4 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0 max-sm:p-3">
        {/* Telefono: il titolo lo dice già il passo in alto. */}
        <div className="flex items-center gap-2 max-sm:hidden">
          <div className="h-8 w-8 rounded-md bg-orange-50 text-orange-600 flex items-center justify-center max-sm:hidden">
            <Home className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{tr("Dati del bagno")}</h2>
            <p className="text-[11px] text-muted-foreground max-sm:hidden">
              {tr("Tipo di intervento, numero di bagni e superficie.")}
            </p>
          </div>
        </div>

        {rilievo && (rilievo.codice || rilievo.titoloPianta) && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[11px] text-emerald-950 max-sm:rounded-none max-sm:border-x-0 max-sm:px-0 max-sm:bg-transparent">
            <p className="flex min-w-0 flex-wrap items-center gap-1.5">
              <ClipboardList className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>
                {rilievo.misure ? tr("Misure dalla pianta del sopralluogo") : tr("Dati dal sopralluogo")}
                {rilievo.codice && rilievo.collegamento.survey_id ? <> · <Link className="underline" to={`/azienda/sopralluoghi/${rilievo.collegamento.survey_id}`}>{rilievo.codice}</Link></> : null}
                {rilievo.titoloPianta && rilievo.collegamento.planimetria_id ? <> · <Link className="underline" to={`/azienda/planimetrie/${rilievo.collegamento.planimetria_id}`}>{rilievo.titoloPianta}</Link></> : null}
              </span>
              {rilievo.misure && (rilievo.misure.stimate.contorno || rilievo.misure.stimate.altezza) && <span className="text-violet-700">≈ {tr("misure ancora da confermare sul posto")}</span>}
            </p>
            {diversi.length > 0 ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums">{diversi.map((d) => `${tr(ETICHETTE_LOCALE[d.campo])}: ${num(d.nelPreventivo)} → ${num(d.nelRilievo)}`).join(" · ")}</span>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" onClick={riallinea}><RefreshCw className="h-3 w-3" />{tr("Riallinea al sopralluogo")}</Button>
              </span>
            ) : <span className="text-emerald-700">{tr("Allineato al sopralluogo")}</span>}
          </div>
        )}

        {/* Tipo intervento */}
        <div>
          <Label className="text-xs">{tr("Tipo di intervento")}</Label>
          {model ? <InterventoScelto intervento={model} /> : <Select
            value={form.tipo_intervento ?? ""}
            onValueChange={(v) => onChange("tipo_intervento", v)}
          >
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder={tr("Seleziona il tipo di intervento")} />
            </SelectTrigger>
            <SelectContent>
              {TIPI_INTERVENTO.map((t) => (
                <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>}
        </div>

        {/* Immobile */}
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-12 sm:col-span-6">
            <Label className="text-xs">{tr("Tipo immobile")}</Label>
            <Select
              value={form.immobile_tipo ?? ""}
              onValueChange={(v) => onChange("immobile_tipo", v)}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder={tr("Seleziona")} />
              </SelectTrigger>
              <SelectContent>
                {TIPI_IMMOBILE.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label className="text-xs">{tr("N. bagni")}</Label>
            <Input
              type="number"
              step={1}
              inputMode="numeric"
              min={1}
              value={form.numero_bagni ?? ""}
              onChange={(e) => onChange("numero_bagni", toInt(e.target.value))}
              placeholder="1"
              className="h-9 tabular-nums"
            />
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label className="text-xs">{tr("Superficie bagno (m²)")}</Label>
            <CampoDecimale
              value={form.immobile_superficie_mq}
              onCommit={(v) => onChange("immobile_superficie_mq", v == null ? null : Math.max(0, v))}
              placeholder="6"
              className="h-9 tabular-nums"
            />
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label className="text-xs">{tr("Anno")}</Label>
            <Input
              type="number"
              step={1}
              inputMode="numeric"
              value={form.immobile_anno ?? ""}
              onChange={(e) => onChange("immobile_anno", toInt(e.target.value))}
              placeholder="1975"
              className="h-9 tabular-nums"
            />
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label className="text-xs">{tr("Piani")}</Label>
            <Input
              type="number"
              step={1}
              inputMode="numeric"
              min={0}
              value={form.immobile_piani ?? ""}
              onChange={(e) => onChange("immobile_piani", toInt(e.target.value))}
              placeholder="1"
              className="h-9 tabular-nums"
            />
          </div>
        </div>

        {/* ─── Calcolatore rivestimenti ───────────────────────────────────────── */}
        {/* Telefono: niente riquadro né titolo, i campi stanno col resto del modulo. */}
        <div className="rounded-xl border border-orange-100 bg-orange-50/40 p-3 space-y-3 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
          <div className="flex items-center gap-1.5 max-sm:hidden">
            <Calculator className="h-3.5 w-3.5 text-orange-600" />
            <span className="text-xs font-semibold text-slate-800">{tr("Calcolatore rivestimenti")}</span>
          </div>
          <div className="grid grid-cols-12 gap-3 items-end">
            <div className="col-span-6 sm:col-span-3">
              <Label className="text-xs">{tr("Perimetro bagno (m)")}</Label>
              <CampoDecimale
                value={form.perimetro_ml}
                onCommit={(v) => onChange("perimetro_ml", v == null ? null : Math.max(0, v))}
                placeholder="10" className="h-9 tabular-nums"
              />
            </div>
            <div className="col-span-6 sm:col-span-3">
              <Label className="text-xs">{tr("Altezza")}<span className="max-sm:hidden"> {tr("rivestimento")}</span> (m)</Label>
              <CampoDecimale
                value={form.altezza_rivestimento_m}
                onCommit={(v) => onChange("altezza_rivestimento_m", v == null ? null : Math.max(0, v))}
                placeholder="2,1" className="h-9 tabular-nums"
              />
            </div>
            <div className="col-span-12 sm:col-span-6">
              {riv ? (
                <p className="text-[11px] text-slate-700">
                  {tr("Pavimento:")} <span className="font-semibold tabular-nums">{riv.pavimento_mq} m²</span> {tr("· Rivestimento pareti:")}{" "}
                  <span className="font-semibold tabular-nums">≈ {riv.rivestimento_mq} m²</span><span className="max-sm:hidden">{tr(". Usa questi m² nelle voci pavimento/rivestimento del computo.")}</span>
                  {netto && netto.detrazioniMq > 0 && <><br />{tr("Al netto di porte e finestre della pianta:")} <span className="font-semibold tabular-nums">{num(netto.nettoMq)} m²</span> <span className="text-muted-foreground">(−{num(netto.detrazioniMq)} m²)</span></>}
                </p>
              ) : (
                <p className="text-[10px] text-muted-foreground max-sm:hidden">
                  {tr("Inserisci perimetro e altezza: stimo i m² di pavimento (= superficie bagno) e di rivestimento pareti.")}
                </p>
              )}
            </div>
          </div>
        </div>

        {rilievo?.misure && rilievo.misure.elementi.length > 0 && (
          <p className="text-[11px] text-slate-700">
            <span className="font-medium">{tr("Rilevato nel sopralluogo:")}</span> {rilievo.misure.elementi.map((e) => e.etichetta).join(" · ")}
            <span className="text-muted-foreground max-sm:hidden"> — {tr("promemoria per il computo: le voci e i prezzi restano quelli del tuo listino.")}</span>
          </p>
        )}

        {/* ─── Bagno accessibile ──────────────────────────────────────────────── */}
        <div className="rounded-xl border p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="bgn-accessibile" className="flex items-center gap-1.5 text-xs font-medium text-slate-800 cursor-pointer">
              <Accessibility className="h-3.5 w-3.5 text-blue-600" />
              {tr("Bagno accessibile (disabili / anziani)")}
            </Label>
            <Switch id="bgn-accessibile" checked={form.accessibile ?? false} onCheckedChange={(v) => onChange("accessibile", v)} />
          </div>
          {form.accessibile && (
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <p className="text-[11px] text-blue-900">
                <span className="max-sm:hidden">
                  {tr("Bagno accessibile: valuta **maniglioni**, **piatto doccia a filo pavimento** e sanitari ergonomici.").split("**").map((pezzo, i) => (i % 2 ? <strong key={i}>{pezzo}</strong> : pezzo))}
                </span>
                <span className="sm:hidden">{tr("Valuta maniglioni, piatto doccia a filo e sanitari ergonomici.")}</span>
              </p>
            </div>
          )}
        </div>

        {/* Vincoli / note */}
        <div>
          <Label className="text-xs">{tr("Vincoli e note")}</Label>
          <Textarea
            value={form.note ?? ""}
            onChange={(e) => onChange("note", e.target.value || null)}
            placeholder={isMobile ? tr("Vincoli, accessi, orari…") : tr("Es. immobile in zona vincolata, condominio con orari cantiere, accesso difficoltoso…")}
            className="min-h-20 text-sm max-sm:min-h-16"
          />
          <p className="text-[10px] text-muted-foreground mt-0.5 max-sm:hidden">
            {tr("Vincoli edilizi/condominiali e annotazioni utili per il preventivo.")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

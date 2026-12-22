import { PassoFacoltativo } from "@/components/moduli/PassoFacoltativo";
import { specializzazione } from "@/lib/moduli-vendita/settori";
import { isSport } from "@/lib/moduli-vendita/sportCatalog";
/**
 * StepImmobile — dati dell'immobile + tipo intervento.
 * L'indirizzo dei lavori (via, città, CAP, provincia) sta nel passo Cliente.
 *
 * Campi: tipo immobile, superficie mq,
 * anno e piani dove servono (`passoDati.ts`), tipo intervento (select) e vincoli/note. Tutti controllati,
 * salvano sul progetto via `onChange`.
 *
 * NB: la tabella `rst_progetti` non ha una colonna dedicata "vincoli": usiamo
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
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Home, Calculator, ClipboardList, RefreshCw } from "lucide-react";
import { stimaSuperficiVani } from "@/lib/ristrutturazione/calcoli";
import type { RstProgetto } from "@/types/ristrutturazione";
import type { RstFormPatch } from "./types";
import type { SalesIntervention } from "@/lib/moduli-vendita/areas";
import { InterventoScelto } from "@/components/moduli/InterventoScelto";
import { CampiAnnoPiani, useCampoVisibile } from "@/components/moduli/CampiAnnoPiani";
import { ETICHETTE_SUPERFICIE, domandeRistrutturazione } from "@/lib/moduli/passoDati";
import { differenzeRst } from "@/lib/ristrutturazione/catenaSopralluogo";
import type { RilievoDellaRistrutturazione } from "@/lib/ristrutturazione/collegamentoSopralluogo";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  form: Partial<RstProgetto>;
  onChange: <K extends keyof RstFormPatch>(key: K, value: RstFormPatch[K]) => void;
  /** L'intervento della libreria, se il preventivo nasce da un modello. */
  model?: SalesIntervention;
  /** Il sopralluogo da cui nasce il preventivo, se c'è. */
  rilievo?: RilievoDellaRistrutturazione;
}

/** Tipi di intervento tipici per una ristrutturazione. */
const TIPI_INTERVENTO = [
  { value: "ristrutturazione_completa", label: "Ristrutturazione completa" },
  { value: "ristrutturazione_parziale", label: "Ristrutturazione parziale" },
  { value: "ristrutturazione_bagno", label: "Ristrutturazione bagno" },
  { value: "ristrutturazione_cucina", label: "Ristrutturazione cucina" },
  { value: "manutenzione_straordinaria", label: "Manutenzione straordinaria" },
  { value: "efficientamento_energetico", label: "Efficientamento energetico" },
  { value: "ampliamento", label: "Ampliamento" },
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
  const diversi = rilievo ? differenzeRst(form, rilievo.dati) : [];
  const nomiMisure = { immobile_superficie_mq: tr("Superficie"), numero_vani: tr("N. vani"), altezza_media_m: tr("Altezza media (m)") };
  const num = (v: number | null) => (v === null ? "—" : Number(v).toLocaleString(intlCampo(), { maximumFractionDigits: 2 }));
  const isMobile = useIsMobile();
  // Stima superfici da vani (puro, nessuno stato): pavimenti/soffitti/pareti/tinteggiature.
  const spec = specializzazione(model?.id);
  const sport = isSport(model?.id);
  // Una tenda o una carta da parati non hanno vani né piani: ogni lavoro chiede solo i suoi dati.
  const domande = domandeRistrutturazione(model?.id);
  const vediSuperficie = useCampoVisibile(domande.superficie !== null, form.immobile_superficie_mq);
  const vediVani = useCampoVisibile(domande.vani, form.numero_vani);
  const vediAltezza = useCampoVisibile(domande.altezza, form.altezza_media_m);
  const superfici = form.immobile_superficie_mq != null && form.immobile_superficie_mq > 0
    ? stimaSuperficiVani(form.immobile_superficie_mq, form.altezza_media_m ?? 2.7, form.numero_vani ?? 1)
    : null;
  const campoVani = (
    <div className="col-span-6 sm:col-span-3">
      <Label htmlFor="rst-vani" className="text-xs">{tr("N. vani")}</Label>
      <Input
        id="rst-vani" type="number" step={1} inputMode="numeric" min={1}
        value={form.numero_vani ?? ""}
        onChange={(e) => onChange("numero_vani", toInt(e.target.value))}
        placeholder="4" className="h-9 tabular-nums"
      />
    </div>
  );
  const campoAltezza = (
    <div className="col-span-6 sm:col-span-3">
      <Label htmlFor="rst-altezza" className="text-xs">{tr("Altezza media (m)")}</Label>
      <CampoDecimale
        id="rst-altezza"
        value={form.altezza_media_m}
        onCommit={(v) => onChange("altezza_media_m", v == null ? null : Math.max(0, v))}
        placeholder="2,7" className="h-9 tabular-nums"
      />
    </div>
  );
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
            <h2 className="text-sm font-semibold text-slate-900">{spec ? spec.area.title : sport ? tr("Impianto sportivo") : tr("Immobile")}</h2>
            <p className="text-[11px] text-muted-foreground max-sm:hidden">
              {spec ? spec.area.summary : sport ? tr("Dati del sito e attività previste.") : tr("Dati dell'immobile e tipo di intervento.")}
            </p>
          </div>
        </div>

        <PassoFacoltativo />

        {rilievo && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[11px] text-emerald-950">
            <p className="flex min-w-0 items-center gap-1.5">
              <ClipboardList className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>{tr("Dati dal sopralluogo")}{rilievo.codice && <> · <Link className="underline" to={`/azienda/sopralluoghi/${rilievo.surveyId}`}>{rilievo.codice}</Link></>}</span>
            </p>
            {diversi.length > 0 ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums">{diversi.map((d) => `${nomiMisure[d.campo]}: ${num(d.nelPreventivo)} → ${num(d.nelRilievo)}`).join(" · ")}</span>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" onClick={() => diversi.forEach((d) => onChange(d.campo, d.nelRilievo))}><RefreshCw className="h-3 w-3" />{tr("Riallinea al sopralluogo")}</Button>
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

        {spec ? <div className="rounded-lg border p-4 text-sm space-y-2">
          <p className="font-semibold">{spec.focus}</p>
          <p>{spec.area.survey}.</p>
          <p>{spec.area.start} · {spec.area.end}</p>
        </div> : null}
        <div className="grid grid-cols-12 gap-3 empty:hidden">
          {sport ? <div className="col-span-12 sm:col-span-6"><Label>{tr("Destinazione")}</Label><p>{tr("Impianto sportivo")}</p></div> : domande.immobile && <div className="col-span-12 sm:col-span-6">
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
          </div>}
          {vediSuperficie && <div className="col-span-12 sm:col-span-6">
            <Label htmlFor="rst-superficie" className="text-xs">{tr(ETICHETTE_SUPERFICIE[domande.superficie ?? "immobile"])}</Label>
            <CampoDecimale
              id="rst-superficie"
              value={form.immobile_superficie_mq}
              onCommit={(v) => onChange("immobile_superficie_mq", v == null ? null : Math.max(0, v))}
              placeholder="85"
              className="h-9 tabular-nums"
            />
          </div>}
          {!domande.vani && vediVani && campoVani}
          {!domande.vani && vediAltezza && campoAltezza}
          <CampiAnnoPiani
            chiede={domande}
            anno={form.immobile_anno} onAnno={(v) => onChange("immobile_anno", v)}
            piani={form.immobile_piani} onPiani={(v) => onChange("immobile_piani", v)}
          />
        </div>

        {/* ─── Calcolatore superfici da vani ──────────────────────────────────── */}
        {/* Telefono: niente riquadro né titolo, i campi stanno col resto del modulo. */}
        {domande.vani && <div className="rounded-xl border border-orange-100 bg-orange-50/40 p-3 space-y-3 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
          <div className="flex flex-wrap items-center gap-1.5 max-sm:hidden">
            <Calculator className="h-3.5 w-3.5 text-orange-600" />
            <span className="text-xs font-semibold text-slate-800">{tr("Calcolatore superfici")}</span>
            <span className="text-[10px] text-muted-foreground max-sm:hidden">{tr("— stima da superficie + n. vani + altezza")}</span>
          </div>
          <div className="grid grid-cols-12 gap-3 items-end">
            {campoVani}
            {campoAltezza}
            <div className="col-span-12 sm:col-span-6">
              {superfici ? (
                <p className="text-[11px] text-slate-700">
                  <span className="max-sm:hidden">{tr("Stima:")} </span><span className="font-semibold tabular-nums">{superfici.pavimenti} m²</span> {tr("pavimenti/soffitti")} ·{" "}
                  <span className="font-semibold tabular-nums">≈ {superfici.pareti} m²</span> {tr("pareti")} ·{" "}
                  <span className="font-semibold tabular-nums">≈ {superfici.tinteggiature} m²</span> {tr("tinteggiature")}
                </p>
              ) : (
                <p className="text-[10px] text-muted-foreground max-sm:hidden">
                  {tr("Inserisci la superficie (sopra), il n. di vani e l'altezza: stimo pavimenti, pareti e tinteggiature.")}
                </p>
              )}
            </div>
          </div>
        </div>}

        {/* Vincoli / note */}
        <div>
          <Label className="text-xs">{tr("Vincoli e note")}</Label>
          <Textarea
            value={form.note ?? ""}
            onChange={(e) => onChange("note", e.target.value || null)}
            placeholder={spec ? spec.focus : sport || isMobile ? tr("Vincoli, accessi, orari…") : tr("Es. immobile in zona vincolata, condominio con orari cantiere, accesso difficoltoso…")}
            className="min-h-20 text-sm max-sm:min-h-16"
          />
          <p className="text-[10px] text-muted-foreground mt-0.5 max-sm:hidden">
            {spec ? spec.area.extra + " — indicare se richiesti." : sport ? tr("Indica eventuali attività sportive da coordinare.") : tr("Vincoli edilizi/condominiali e annotazioni utili per il preventivo.")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

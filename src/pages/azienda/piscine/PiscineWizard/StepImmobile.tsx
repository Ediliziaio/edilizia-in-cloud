/**
 * StepImmobile — dati dell'immobile e della piscina.
 * L'indirizzo dei lavori (via, città, CAP, provincia) sta nel passo Cliente.
 *
 * Campi: tipo immobile, superficie
 * (specchio d'acqua), profondità media (in cm, nella colonna `immobile_piani`), tipo intervento, tipo piscina (interrata /
 * fuori terra / skimmer / sfioro) e tipo costruzione (cemento / vetroresina /
 * pannelli / liner). Tutti controllati, salvano sul progetto via `onChange`.
 *
 * NB: la tabella `pis_progetti` non ha una colonna dedicata "vincoli": usiamo
 * il campo generale `note` del progetto per annotare vincoli edilizi/condominiali.
 */
import { PassoFacoltativo } from "@/components/moduli/PassoFacoltativo";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Waves } from "lucide-react";
import type { PisProgetto } from "@/types/piscine";
import type { PisFormPatch } from "./types";
import type { SalesIntervention } from "@/lib/moduli-vendita/areas";
import { InterventoScelto } from "@/components/moduli/InterventoScelto";
import { CampiAnnoPiani } from "@/components/moduli/CampiAnnoPiani";
import { chiedeAnnoEPiani } from "@/lib/moduli/passoDati";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  form: Partial<PisProgetto>;
  onChange: <K extends keyof PisFormPatch>(key: K, value: PisFormPatch[K]) => void;
  /** L'intervento della libreria, se il preventivo nasce da un modello. */
  model?: SalesIntervention;
}

/** Tipi di intervento tipici per una piscina. */
const TIPI_INTERVENTO = [
  { value: "nuova_costruzione", label: "Nuova costruzione" },
  { value: "ristrutturazione", label: "Ristrutturazione piscina" },
  { value: "impianto_trattamento", label: "Rifacimento impianto di trattamento" },
  { value: "copertura", label: "Copertura / tapparella" },
  { value: "manutenzione", label: "Manutenzione" },
  { value: "altro", label: "Altro" },
] as const;

/** Tipo di piscina. */
const TIPI_PISCINA = [
  { value: "interrata", label: "Interrata" },
  { value: "fuori_terra", label: "Fuori terra" },
  { value: "skimmer", label: "A skimmer" },
  { value: "sfioro", label: "A sfioro" },
  { value: "idromassaggio", label: "Idromassaggio / SPA" },
] as const;

/** Tipo di costruzione/struttura della vasca. */
const TIPI_COSTRUZIONE = [
  { value: "cemento_armato", label: "Cemento armato (gunite/casseri)" },
  { value: "vetroresina", label: "Vetroresina (monoblocco)" },
  { value: "pannelli_acciaio", label: "Pannelli in acciaio" },
  { value: "pannelli_pvc", label: "Pannelli in PVC" },
  { value: "liner", label: "Liner / membrana armata" },
] as const;

/** Tipi di immobile. */
const TIPI_IMMOBILE = [
  { value: "appartamento", label: "Appartamento" },
  { value: "villa", label: "Villa / villetta" },
  { value: "casa_indipendente", label: "Casa indipendente" },
  { value: "hotel", label: "Hotel / struttura ricettiva" },
  { value: "centro_sportivo", label: "Centro sportivo / wellness" },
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

export default function StepImmobile({ form, onChange, model }: Props) {
  const tr = useT();
  const isMobile = useIsMobile();
  return (
    <Card>
      {/* Telefono: colonna con spazi fissi, così il titolo nascosto non lascia un buco in cima. */}
      <CardContent className="p-4 sm:p-5 space-y-4 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0 max-sm:p-3">
        {/* Telefono: il titolo lo dice già il passo in alto. */}
        <div className="flex items-center gap-2 max-sm:hidden">
          <div className="h-8 w-8 rounded-md bg-cyan-50 text-cyan-600 flex items-center justify-center max-sm:hidden">
            <Waves className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{tr("Dati piscina")}</h2>
            <p className="text-[11px] text-muted-foreground max-sm:hidden">
              {tr("Tipo di intervento, tipo piscina e struttura.")}
            </p>
          </div>
        </div>

        <PassoFacoltativo />

        {/* Tipo intervento + tipo piscina */}
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-12 sm:col-span-6">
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
          <div className="col-span-12 sm:col-span-6">
            <Label className="text-xs">{tr("Tipo di piscina")}</Label>
            <Select
              value={form.tipo_piscina ?? ""}
              onValueChange={(v) => onChange("tipo_piscina", v)}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder={tr("Interrata / fuori terra / sfioro")} />
              </SelectTrigger>
              <SelectContent>
                {TIPI_PISCINA.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Immobile + piscina */}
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
          <div className="col-span-12 sm:col-span-6">
            <Label className="text-xs">{tr("Struttura vasca")}</Label>
            <Select
              value={form.tipo_costruzione ?? ""}
              onValueChange={(v) => onChange("tipo_costruzione", v)}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder={tr("Cemento / vetroresina / pannelli")} />
              </SelectTrigger>
              <SelectContent>
                {TIPI_COSTRUZIONE.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label className="text-xs">{tr("Specchio acqua (m²)")}</Label>
            <CampoDecimale
              value={form.immobile_superficie_mq}
              onCommit={(v) => onChange("immobile_superficie_mq", v == null ? null : Math.max(0, v))}
              placeholder="32"
              className="h-9 tabular-nums"
            />
          </div>
          <div className="col-span-6 sm:col-span-3">
            <Label htmlFor="piscina-profondita-media" className="text-xs">{tr("Profondità media (cm)")}</Label>
            <Input
              id="piscina-profondita-media"
              value={form.immobile_piani != null ? String(form.immobile_piani) : ""}
              onChange={(e) => { const v = toInt(e.target.value); onChange("immobile_piani", v == null ? null : Math.max(0, v)); }}
              placeholder="150"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              className="h-9 tabular-nums"
            />
          </div>
          {/* L'anno della casa non serve a una piscina: resta solo dove è già scritto. */}
          <CampiAnnoPiani
            chiede={chiedeAnnoEPiani("piscine", model?.id)}
            anno={form.immobile_anno} onAnno={(v) => onChange("immobile_anno", v)}
            piani={null} onPiani={() => undefined}
          />
        </div>

        {/* Vincoli / note */}
        <div>
          <Label className="text-xs">{tr("Vincoli e note")}</Label>
          <Textarea
            value={form.note ?? ""}
            onChange={(e) => onChange("note", e.target.value || null)}
            placeholder={isMobile ? tr("Vincoli, accessi, orari…") : tr("Es. accesso mezzi per lo scavo, falda/terreno, distanze dai confini, posizione locale tecnico, allaccio acqua/elettrico, permessi…")}
            className="min-h-20 text-sm max-sm:min-h-16"
          />
          <p className="text-[10px] text-muted-foreground mt-0.5 max-sm:hidden">
            {tr("Vincoli edilizi/urbanistici (distanze, permessi) e annotazioni utili per il preventivo.")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

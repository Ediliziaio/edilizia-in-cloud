import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ANNO_MINIMO, annoMassimo, annoValido } from "@/lib/moduli/passoDati";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Un campo che per questo lavoro non serve resta comunque se ha già un valore, e non sparisce
 * mentre lo si sta correggendo: una volta visto, rimane fino all'uscita dal passo.
 */
export function useCampoVisibile(serve: boolean, valore: unknown): boolean {
  const pieno = valore != null && valore !== "";
  const [visto, setVisto] = useState(pieno);
  if (pieno && !visto) setVisto(true);
  return serve || pieno || visto;
}

/** L'anno si salva solo quando è un anno vero: scrivendo «1975» non passano più 1, 19 e 197. */
function CampoAnno({ id, valore, onChange }: { id: string; valore: number | null | undefined; onChange: (v: number | null) => void }) {
  const t = useT();
  const [bozza, setBozza] = useState<string | null>(null);
  const [uscito, setUscito] = useState(false);
  const testo = bozza ?? (valore == null ? "" : String(valore));
  const errato = testo !== "" && !annoValido(Number(testo));
  const mostraErrore = errato && (uscito || bozza === null);
  return (
    <>
      <Input
        id={id}
        inputMode="numeric"
        maxLength={4}
        value={testo}
        onChange={(e) => {
          const nuovo = e.target.value.replace(/\D/g, "");
          setBozza(nuovo);
          setUscito(false);
          if (nuovo === "") onChange(null);
          else if (annoValido(Number(nuovo))) onChange(Number(nuovo));
        }}
        onBlur={() => { setUscito(true); if (!errato) setBozza(null); }}
        placeholder="1975"
        aria-invalid={mostraErrore || undefined}
        aria-describedby={mostraErrore ? `${id}-errore` : undefined}
        className="h-9 tabular-nums"
      />
      {mostraErrore && (
        <p id={`${id}-errore`} role="alert" className="mt-0.5 text-[10px] text-rose-700">
          {t("Scrivi un anno tra {da} e {a}.", { da: ANNO_MINIMO, a: annoMassimo() })}
        </p>
      )}
    </>
  );
}

interface Props {
  /** Quali dei due servono per questo lavoro (`chiedeAnnoEPiani`). */
  chiede: { anno: boolean; piani: boolean };
  anno: number | null | undefined;
  piani: number | null | undefined;
  onAnno: (v: number | null) => void;
  onPiani: (v: number | null) => void;
}

/** «Anno di costruzione» e «Piani», uguali negli otto preventivatori. Sono due caselle della griglia a 12 colonne del passo. */
export function CampiAnnoPiani({ chiede, anno, piani, onAnno, onPiani }: Props) {
  const t = useT();
  const id = useId();
  const vediAnno = useCampoVisibile(chiede.anno, anno);
  const vediPiani = useCampoVisibile(chiede.piani, piani);
  return (
    <>
      {vediAnno && (
        <div className="col-span-6 sm:col-span-3">
          <Label htmlFor={`${id}-anno`} className="text-xs">{t("Anno di costruzione")}</Label>
          <CampoAnno id={`${id}-anno`} valore={anno} onChange={onAnno} />
        </div>
      )}
      {vediPiani && (
        <div className="col-span-6 sm:col-span-3">
          <Label htmlFor={`${id}-piani`} className="text-xs">{t("Piani")}</Label>
          <Input
            id={`${id}-piani`}
            type="number"
            step={1}
            inputMode="numeric"
            min={0}
            value={piani ?? ""}
            onChange={(e) => {
              const v = e.target.value.trim() === "" ? NaN : Number(e.target.value);
              onPiani(Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : null);
            }}
            placeholder="2"
            className="h-9 tabular-nums"
          />
        </div>
      )}
    </>
  );
}

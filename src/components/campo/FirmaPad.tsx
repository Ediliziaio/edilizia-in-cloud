/**
 * FirmaPad — canvas firma touch/mouse riusabile (mobile-first, app campo).
 * Pattern ripreso dalla firma cliente di src/components/interventi/RapportinoForm.tsx.
 * onChange riceve il dataURL PNG della firma, o null quando la firma viene cancellata.
 */
import { useState } from "react";
import { Eraser } from "lucide-react";
import { useFirma } from "@/hooks/useFirma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface FirmaPadProps {
  label: string;
  onChange: (dataUrl: string | null) => void;
}

export function FirmaPad({ label, onChange }: FirmaPadProps) {
  const t = useT();
  const [hasDrawn, setHasDrawn] = useState(false);

  const { riquadro, cancella: cancellaFirma } = useFirma({
    colore: "#1a1a1a",
    onTratto: () => setHasDrawn(true),
    onFine: (tela) => onChange(tela.toDataURL("image/png")),
  });

  const clearCanvas = () => {
    cancellaFirma();
    setHasDrawn(false);
    onChange(null);
  };

  return (
    <div className="rounded-2xl border border-border bg-background p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <button
          type="button"
          onClick={clearCanvas}
          disabled={!hasDrawn}
          className="flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-40"
          aria-label={t("Cancella {cosa}", { cosa: label.toLowerCase() })}
        >
          <Eraser className="h-3 w-3" />
          {t("Cancella")}
        </button>
      </div>
      <div className="overflow-hidden rounded-xl border border-dashed border-border bg-white">
        <canvas
          ref={riquadro}
          width={560}
          height={210}
          className="w-full touch-none cursor-crosshair"
          style={{ touchAction: "none" }}
          aria-label={t("Area {cosa}", { cosa: label.toLowerCase() })}
        />
      </div>
      {!hasDrawn && (
        <p className="mt-1.5 text-xs text-muted-foreground">{t("Firma qui sopra con il dito")}</p>
      )}
    </div>
  );
}

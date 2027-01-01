import { useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Eraser, PenTool, Check, X } from "lucide-react";
import { useFirma } from "@/hooks/useFirma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  onFirmaCompleta: (dataUrl: string) => void;
  onAnnulla: () => void;
  nomeTecnico?: string;
  interventoId?: string;
  fullscreen?: boolean;
}

const MIN_COLORED_PIXELS = 500;
const STROKE_COLOR = "#1E3A5F";

export function FirmaDigitaleCanvas({
  onFirmaCompleta,
  onAnnulla,
  nomeTecnico,
  fullscreen = false,
}: Props) {
  const t = useT();
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  const countColoredPixels = useCallback((canvas: HTMLCanvasElement | null): number => {
    if (!canvas) return 0;
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      // A pixel is "colored" if it's not white (R<240 or G<240 or B<240) and alpha is significant
      if (data[i + 3] > 10 && (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240)) {
        count++;
      }
    }
    return count;
  }, []);

  const updateConfirmButton = useCallback((canvas: HTMLCanvasElement | null) => {
    const count = countColoredPixels(canvas);
    if (confirmBtnRef.current) {
      if (count >= MIN_COLORED_PIXELS) {
        confirmBtnRef.current.removeAttribute("disabled");
        confirmBtnRef.current.classList.remove("opacity-50", "cursor-not-allowed");
      } else {
        confirmBtnRef.current.setAttribute("disabled", "true");
        confirmBtnRef.current.classList.add("opacity-50", "cursor-not-allowed");
      }
    }
  }, [countColoredPixels]);

  const { riquadro, tela, cancella } = useFirma({ colore: STROKE_COLOR, sfondo: "#ffffff", onFine: updateConfirmButton });

  const clearCanvas = () => {
    cancella();
    updateConfirmButton(tela.current);
  };

  const handleConferma = () => {
    const canvas = tela.current;
    if (!canvas) return;
    const count = countColoredPixels(canvas);
    if (count < MIN_COLORED_PIXELS) return;
    const dataUrl = canvas.toDataURL("image/png", 0.8);
    onFirmaCompleta(dataUrl);
  };

  const canvasEl = (
    <div className="flex flex-col gap-4">
      {/* Canvas header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <PenTool className="h-4 w-4 text-eic-navy" />
          {t("Firma del tecnico")}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearCanvas}
          className="gap-1 text-xs h-7 text-gray-500 hover:text-red-600"
        >
          <Eraser className="h-3 w-3" />
          {t("Cancella")}
        </Button>
      </div>

      {/* Canvas area */}
      <div className="border-2 border-dashed border-gray-200 rounded-lg overflow-hidden bg-white shadow-inner">
        <canvas
          ref={riquadro}
          width={600}
          height={200}
          className="w-full touch-none cursor-crosshair"
          aria-label={t("Area firma tecnico")}
        />
      </div>

      {/* Tecnico name */}
      {nomeTecnico && (
        <p className="text-center text-sm text-gray-500">
          {t("Firma di: {nome}", { nome: String(nomeTecnico ?? "") })}
        </p>
      )}

      {/* Helper text */}
      <p className="text-xs text-center text-gray-400">
        {t("Firma nello spazio sopra con il dito o il mouse. Assicurati che la firma sia leggibile.")}
      </p>

      {/* Actions */}
      <div className="flex gap-3 justify-end pt-2 border-t">
        <Button type="button" variant="outline" onClick={onAnnulla} className="gap-2">
          <X className="h-4 w-4" />
          {t("Annulla")}
        </Button>
        <Button
          ref={confirmBtnRef}
          type="button"
          onClick={handleConferma}
          disabled
          className="gap-2 opacity-50 cursor-not-allowed"
        >
          <Check className="h-4 w-4" />
          {t("Conferma firma")}
        </Button>
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg p-6">
          {canvasEl}
        </div>
      </div>
    );
  }

  return <div className={cn("w-full")}>{canvasEl}</div>;
}

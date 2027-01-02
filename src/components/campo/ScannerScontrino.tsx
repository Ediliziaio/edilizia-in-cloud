import { senzaRete } from "@/lib/campo/timbra";
import { Images } from "lucide-react";
import { RegolaFoto } from "@/components/ddt/RegolaFoto";
import { ScattoGuidato } from "@/components/ddt/ScattoGuidato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { useScannerScontrino } from "@/lib/campo/useScannerScontrino";
export function ScannerScontrino({
  scanner,
  disabled,
  manuale = false,
}: {
  scanner: ReturnType<typeof useScannerScontrino>;
  disabled: boolean;
  manuale?: boolean;
}) {
  const t = useT();
  const { foto, copia, scegli } = scanner;
  const acquisisci = (f: File): void => { void scegli(f, undefined, !manuale); };
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium focus-within:ring-2">
          <Images className="size-4" aria-hidden="true" />
          {t("Galleria")}
          <input
            type="file"
            className="sr-only"
            accept="image/jpeg,image/png,image/webp,.heic,.heif,.bmp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) acquisisci(f);
            }}
          />
        </label>
        <div className="flex-1 empty:hidden">
          <ScattoGuidato disabled={disabled} acquisisci={acquisisci} />
        </div>
      </div>
      {foto && (
        <div className="flex flex-wrap items-center gap-2">
          <RegolaFoto
            key={foto.name + foto.lastModified}
            file={foto}
            copia={copia}
            scegli={(f) => void scegli(foto, f, !manuale)}
          />
          {manuale && (
            <button
              type="button"
              className="min-h-11 rounded-lg border px-3 text-sm font-medium"
              disabled={scanner.lettura === "leggo" || senzaRete()}
              onClick={() => void scegli(foto, copia)}
            >
              {t("Leggi con l’AI")}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}

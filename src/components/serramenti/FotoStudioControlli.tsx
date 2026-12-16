import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { SrPercorsoCliente } from "@/types/serramenti";
import { SR_PERCORSO_DEFAULT } from "@/types/serramenti";

export function FotoStudioControlli({
  blocchi,
  percorso,
  onBlocchi,
  onPercorso,
}: {
  blocchi?: Record<string, unknown> | null;
  percorso?: SrPercorsoCliente | null;
  onBlocchi: (v: Record<string, unknown>) => void;
  onPercorso: (v: SrPercorsoCliente) => void;
}) {
  const t = useT();
  const piano = percorso ?? SR_PERCORSO_DEFAULT;
  const defaults = blocchi?.modulo_defaults as
    Record<string, unknown> | undefined;
  const disattivata =
    (blocchi?.pagina_percorso as { senzaFoto?: boolean })?.senzaFoto &&
    !(defaults?.pagina_percorso as { senzaFoto?: boolean })?.senzaFoto;
  const fotoAttive = piano.immagini_illustrative ?? !disattivata;
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3 text-sm sm:grid-cols-2">
      <legend className="px-1 text-xs font-semibold">
        {t("Fotografie del preventivo")}
      </legend>
      <label>
        {t("Pagine interne")}
        <UniformSelect
          className="mt-1 block w-full rounded-md border bg-background p-2"
          value={
            blocchi?.studio_immagini === "essenziale"
              ? "essenziale"
              : "editoriale"
          }
          onChange={(e) =>
            onBlocchi({ ...blocchi, studio_immagini: e.currentTarget.value })
          }
        >
          <option value="editoriale">
            {t("Foto aziendali e illustrative")}
          </option>
          <option value="essenziale">
            {t("Solo foto aziendali e di prodotto")}
          </option>
        </UniformSelect>
      </label>
      <label>
        {t("Fasi del lavoro")}
        <UniformSelect
          className="mt-1 block w-full rounded-md border bg-background p-2"
          value={fotoAttive ? "foto" : "testo"}
          onChange={(e) =>
            onPercorso({
              ...piano,
              immagini_illustrative: e.currentTarget.value === "foto",
            })
          }
        >
          <option value="foto">{t("Percorso fotografico")}</option>
          <option value="testo">{t("Solo testo")}</option>
        </UniformSelect>
      </label>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {t(
          "Le foto caricate per le singole pagine hanno la precedenza. Copertina, chiusura e disegni del configuratore restano invariati.",
        )}
      </p>
    </fieldset>
  );
}

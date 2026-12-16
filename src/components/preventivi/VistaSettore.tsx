import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  leggiVista,
  viste,
  type Campione,
} from "@/lib/moduli-vendita/visteOfferta";
export function VistaSettore({
  id,
  blocchi,
  modifica,
  disabled,
}: {
  id: string;
  blocchi: unknown;
  modifica: (patch: Record<string, unknown>) => void;
  disabled?: boolean;
}) {
  const t = useT(),
    modulo = id.split(":")[1];
  const { vista, consigliata, scelta, campioni, presentazione } = leggiVista(
    modulo,
    blocchi,
  );
  if (consigliata === "classico") return null;
  const update = (patch: Record<string, unknown>) =>
    modifica({
      pdf_blocchi: { ...(blocchi as Record<string, unknown>), ...patch },
    });
  const colori = ["#b18861", "#d9cdb6", "#858f94"];
  const change = (i: number, patch: Partial<Campione>) => {
    const lista = Array.from(
      { length: 3 },
      (_, k) => campioni[k] ?? { nome: "", colore: colori[k] },
    );
    lista[i] = { ...lista[i], ...patch };
    update({ studio_finiture: lista });
  };
  return (
    <fieldset
      disabled={disabled}
      className="mb-4 space-y-3 rounded-xl border bg-white p-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          {t("Vista delle pagine interne")}
          <UniformSelect
            className="max-w-full rounded-lg border p-2"
            value={scelta ?? ""}
            onChange={(e) => update({ studio_vista: e.target.value || null })}
          >
            <option value="">
              {t("Consigliata")} · {t(viste[consigliata][0])}
            </option>
            {Object.entries(viste).map(([k, [nome]]) => (
              <option key={k} value={k}>
                {t(nome)}
              </option>
            ))}
          </UniformSelect>
        </label>
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          {t("Presentazione")}
          <UniformSelect
            className="max-w-full rounded-lg border p-2"
            value={presentazione}
            onChange={(e) => update({ studio_presentazione: e.target.value })}
          >
            <option value="rapida">
              {t("Rapida · meno foto di repertorio")}
            </option>
            <option value="commerciale">{t("Commerciale · automatica")}</option>
            <option value="premium">
              {t("Premium · pagina dedicata al progetto con foto")}
            </option>
          </UniformSelect>
        </label>
        <span className="text-xs text-slate-600">{t(viste[vista][1])}</span>
      </div>
      {vista === "interni" && (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex min-w-0 items-center gap-2">
                <input
                  type="color"
                  aria-label={t("Colore finitura") + " " + (i + 1)}
                  className="h-9 w-10 shrink-0"
                  value={campioni[i]?.colore ?? colori[i]}
                  onChange={(e) => change(i, { colore: e.target.value })}
                />
                <input
                  type="text"
                  className="min-w-0 flex-1 rounded-lg border p-2 text-xs"
                  aria-label={t("Nome finitura") + " " + (i + 1)}
                  maxLength={32}
                  placeholder={t("Finitura") + " " + (i + 1)}
                  value={campioni[i]?.nome ?? ""}
                  onChange={(e) => change(i, { nome: e.target.value })}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-600">
            {t(
              "Nel PDF compaiono solo i campioni con un nome, nella sezione Come funziona. I colori sono indicativi.",
            )}
          </p>
        </>
      )}
    </fieldset>
  );
}

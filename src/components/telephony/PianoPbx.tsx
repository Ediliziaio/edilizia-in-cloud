import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { preparaPbx, type GruppoPbx } from "@/lib/centralinoPbx";
import { Button } from "@/components/ui/button";

const nuovo = (): GruppoPbx => ({
  nome: "",
  interni: "",
  modalita: "linear",
  squillo: 15,
  attesa: 90,
});
const field = "mt-1 w-full min-w-0 rounded-md border bg-background p-2 text-sm";
export function PianoPbx() {
  const [groups, set] = useState([nuovo()]);
  const [error, fail] = useState("");
  const [busy, working] = useState(false);
  const change = (next: GruppoPbx[]) => {
    fail("");
    set(next);
  };
  async function download() {
    working(true);
    fail("");
    try {
      const files = preparaPbx(groups);
      const { zipSync, strToU8 } = await import("fflate");
      const zip = zipSync(
        Object.fromEntries(
          Object.entries(files).map(([name, value]) => [name, strToU8(value)]),
        ),
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([new Uint8Array(zip)], { type: "application/zip" }),
      );
      a.download = "centralino-asterisk-bozza.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Esportazione non riuscita.");
    } finally {
      working(false);
    }
  }
  return (
    <details className="min-w-0 border-t pt-3">
      <summary className="cursor-pointer font-semibold">
        Menu e code per Asterisk 20
      </summary>
      <p className="my-3 text-xs leading-5 text-muted-foreground">
        Bozza da scaricare per il tecnico. Usa gli interni SIP del centralino
        fisico, separati dai codici vocali dell’AI. Nessuna modifica alla linea.
        Il piano si perde uscendo dalla pagina.
      </p>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {groups.map((g, i) => {
          const patch = (p: Partial<GruppoPbx>) =>
            change(groups.map((v, k) => (k === i ? { ...v, ...p } : v)));
          return (
            <fieldset
              key={i}
              className="min-w-0 space-y-2 rounded-lg border p-3"
            >
              <legend className="px-1 font-medium">
                {groups.length > 1 ? "Tasto " + (i + 1) : "Ingresso diretto"}
              </legend>
              <label className="block">
                Reparto
                <input
                  className={field}
                  maxLength={60}
                  value={g.nome}
                  placeholder="Assistenza"
                  onChange={(e) => patch({ nome: e.target.value })}
                />
              </label>
              <label className="block">
                Interni SIP in ordine
                <input
                  className={field}
                  value={g.interni}
                  placeholder="201, 202"
                  onChange={(e) => patch({ interni: e.target.value })}
                />
              </label>
              <label className="block">
                Squillo
                <UniformSelect
                  className={field}
                  value={g.modalita}
                  onChange={(e) =>
                    patch({
                      modalita:
                        e.target.value === "linear" ? "linear" : "ringall",
                    })
                  }
                >
                  <option value="linear">A cascata</option>
                  <option value="ringall">Simultaneo</option>
                </UniformSelect>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["squillo", "attesa"] as const).map((k) => (
                  <label key={k}>
                    {k === "squillo" ? "Squillo (s)" : "Attesa (s)"}
                    <input
                      type="number"
                      min={5}
                      max={k === "squillo" ? 60 : 300}
                      className={field}
                      value={g[k] || ""}
                      onChange={(e) => patch({ [k]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </div>
              {groups.length > 1 && (
                <Button
                  variant="outline"
                  type="button"
                  size="sm"
                  onClick={() => change(groups.filter((_, k) => k !== i))}
                >
                  Rimuovi reparto
                </Button>
              )}
            </fieldset>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={groups.length >= 9}
          onClick={() => change([...groups, nuovo()])}
        >
          Aggiungi reparto
        </Button>
        <ol className="space-y-1 break-words rounded bg-muted p-3 text-xs">
          {groups.map((g, i) => (
            <li key={i}>
              {groups.length > 1 ? i + 1 + " · " : ""}
              {g.nome || "Reparto"} →{" "}
              {g.interni
                .trim()
                .split(/[ ,]+/)
                .join(g.modalita === "linear" ? " → " : " + ") ||
                "Interni da inserire"}
            </li>
          ))}
        </ol>
        <p className="text-xs leading-5">
          Coda con musica per 10 chiamanti. A tempo esaurito, tasto errato o
          coda piena la chiamata termina. Con più reparti serve registrare il
          messaggio del menu.
        </p>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="button" size="sm" onClick={download}>
          {busy ? "Preparazione…" : "Scarica bozza ZIP"}
        </Button>
      </fieldset>
    </details>
  );
}

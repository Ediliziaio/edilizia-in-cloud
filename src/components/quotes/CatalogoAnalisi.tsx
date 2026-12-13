import { useState, useMemo, type ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import url from "@/lib/preventivi/firenze2026.json?url";
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import {
  componiAnalisi,
  type AnalisiFirenze,
} from "@/lib/preventivi/catalogoAnalisi";
import {
  dettaglioRisorse,
  soldi,
  categorieCosto,
  numeroCosto,
  type RisorsaCosto,
} from "@/lib/preventivi/analisiCosti";
import { Button } from "@/components/ui/button";

const euro = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const campo = "min-w-0 rounded-md border bg-background p-2 text-sm";
export function CatalogoAnalisi({
  unita,
  quantita = 1,
  codice,
  onUsa,
}: {
  unita?: string;
  quantita?: number;
  codice?: string | null;
  onUsa: (a: AnalisiFirenze, r: RisorsaCosto[]) => void;
}) {
  const [testo, cerca] = useState(codice?.startsWith("TOS26_") ? codice : "");
  const [max, limite] = useState(12);
  const [voce, scegli] = useState<AnalisiFirenze>();
  const [prezzi, cambia] = useState<Record<number, string>>({});
  const dati = useQuery({
    queryKey: ["firenze-analisi", url],
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error();
      const json = await res.json();
      if (json?.analisi?.length !== 2000) throw new Error();
      return json.analisi as AnalisiFirenze[];
    },
  });
  const elenco = useMemo(() => {
    const normalizza = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/paviment[oi]\b/g, "paviment");
    const parole = normalizza(testo.trim()).split(/\s+/);
    return (dati.data ?? []).filter((a) => {
      if (unita !== undefined && !unitaCompatibili(unita, a.um)) return false;
      const s = normalizza(
        [a.codice, a.titolo, a.categoria, ...a.risorse.map((r) => r[2])].join(
          " ",
        ),
      );
      return parole.every((p) => s.includes(p));
    });
  }, [dati.data, testo, unita]);
  const risorse = useMemo(
    () => (voce ? componiAnalisi(voce, prezzi) : []),
    [voce, prezzi],
  );
  const d = dettaglioRisorse(risorse, quantita);
  const valido =
    quantita > 0 &&
    !d.incompleto &&
    d.costo > 0 &&
    risorse.every((r) => Number(numeroCosto(r.prezzo)) > 0);
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-muted/30 p-3 text-sm">
      <p className="text-xs">
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href="https://dati.toscana.it/dataset/prezzario-lavori-2026"
        >
          Regione Toscana · Firenze 2026
        </a>{" "}
        ·{" "}
        <a
          href="https://creativecommons.org/licenses/by/3.0/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          CC BY 3.0
        </a>{" "}
        · Selezione dei costi diretti, senza spese generali e utile.
        Personalizza i prezzi prima di applicarli.
      </p>
      {dati.isError ? (
        <Button type="button" onClick={() => void dati.refetch()}>
          Catalogo non disponibile. Riprova
        </Button>
      ) : dati.isLoading ? (
        <p role="status">Carico le analisi…</p>
      ) : !voce ? (
        <>
          <input
            className={campo + " w-full"}
            type="search"
            aria-label="Cerca analisi"
            placeholder="Cerca per codice o parole, ad esempio intonaco civile"
            value={testo}
            onChange={(e) => {
              cerca(e.target.value);
              limite(12);
            }}
          />
          <p role="status">
            {elenco.length} analisi{" "}
            {unita !== undefined
              ? "compatibili con " + (unita || "l’unità della voce")
              : ""}
          </p>
          <div className="max-h-64 divide-y overflow-auto">
            {elenco.slice(0, max).map((a) => (
              <button
                type="button"
                className="block w-full p-2 text-left hover:bg-background"
                key={a.codice}
                onClick={() => {
                  scegli(a);
                  cambia({});
                }}
              >
                <strong>
                  {a.codice} · {euro(+a.diretto)}/{a.um}
                </strong>
                <span className="line-clamp-2">{a.titolo}</span>
              </button>
            ))}
            {elenco.length > max && (
              <Button
                type="button"
                variant="outline"
                onClick={() => limite(max + 24)}
              >
                Altre analisi
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            className="underline"
            onClick={() => scegli(undefined)}
          >
            ‹ Torna ai risultati
          </button>
          <p>
            <strong>{voce.codice}</strong> · {voce.titolo}
          </p>
          <div className="max-h-72 divide-y overflow-auto">
            {d.righe.map(({ risorsa: r, importo }, i) => (
              <label
                className="grid items-center gap-2 py-2 sm:grid-cols-[1fr_8rem_6rem]"
                key={i}
              >
                <span>
                  <b>{categorieCosto[r.tipo]}</b> · {r.quantita} {r.unita}/
                  {voce.um}
                  <br />
                  {r.nome}
                </span>
                <span>
                  €/{r.unita}
                  <input
                    inputMode="decimal"
                    className={campo + " w-full"}
                    value={r.prezzo}
                    onChange={(e) => cambia({ ...prezzi, [i]: e.target.value })}
                  />
                </span>
                <strong>{importo === null ? "—" : euro(soldi(importo))}</strong>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <strong aria-live="polite">
              {valido
                ? "Costo diretto per " +
                  quantita +
                  " " +
                  voce.um +
                  " · " +
                  euro(soldi(d.costo))
                : "Verifica prezzi e quantità positive"}
            </strong>
            <Button type="button" variant="outline" onClick={() => cambia({})}>
              Ripristina prezzi
            </Button>
            <Button
              type="button"
              disabled={!valido}
              onClick={() => onUsa(voce, risorse)}
            >
              {unita === undefined
                ? "Aggiungi al modello"
                : "Usa queste risorse"}
            </Button>
          </div>
          <p className="text-xs">
            Arrotondamento per risorsa al centesimo.{" "}
            {unita === undefined
              ? "Salva una versione aziendale per riutilizzare queste risorse. Nel computo passano il codice e il costo unitario."
              : "Controlla e salva l’analisi per conservare le modifiche."}
          </p>
        </>
      )}
    </section>
  );
}
export function AnalisiSuRichiesta(
  props: ComponentProps<typeof CatalogoAnalisi>,
) {
  const [aperto, apri] = useState(false);
  return (
    <details
      className="rounded-lg border p-2"
      onToggle={(e) => apri(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Da 2.000 analisi di costo
      </summary>
      {aperto && <CatalogoAnalisi {...props} />}
    </details>
  );
}

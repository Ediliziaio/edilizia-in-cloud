import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  usePrezzarioFonti,
  usePrezzarioVociPagina,
  PREZZARIO_PAGE_SIZE,
} from "@/lib/prezzario/queries";
import { raccolte, type Riga } from "@/lib/preventivi/modelliLavoro";
import { daRegionale } from "@/lib/preventivi/libreriaModelli";
const voci = raccolte.flatMap((m) => m.righe);
const stile = "rounded border bg-background p-2 min-w-0";
export default function CatalogoModelli({
  aggiungi,
}: {
  aggiungi: (r: Riga) => void;
}) {
  const [id, fonte] = useState("");
  const [testo, scrivi] = useState("");
  const [termine, cerca] = useState("");
  const [pagina, vai] = useState(0);
  const [opere, filtra] = useState(false);
  const fonti = usePrezzarioFonti();
  const f = fonti.data?.find((x) => x.id === id);
  const lombardia =
    f?.regione === "Lombardia" &&
    f.anno === 2026 &&
    f.nome === "Prezzario Regione Lombardia 2026";
  const elenco = usePrezzarioVociPagina({
    fonteId: f?.id ?? null,
    search: termine,
    prefissoCodice: lombardia && opere ? "LOM261.OC" : undefined,
    pagina,
  });
  const base = voci.filter((v) =>
    v.nome.toLowerCase().includes(testo.trim().toLowerCase()),
  );
  const righe = f
    ? (elenco.data?.voci ?? []).map((v) => daRegionale(f, v))
    : base.slice(
        pagina * PREZZARIO_PAGE_SIZE,
        (pagina + 1) * PREZZARIO_PAGE_SIZE,
      );
  const totale = f ? elenco.data?.totale : base.length;
  return (
    <section className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <UniformSelect
          aria-label="Fonte del catalogo"
          className={stile}
          value={id}
          onChange={(e) => {
            fonte(e.target.value);
            filtra(false);
            vai(0);
            cerca(testo.trim());
          }}
        >
          <option value="">Listini di settore</option>
          {fonti.data?.map((x) => (
            <option key={x.id} value={x.id}>
              {x.regione} {x.anno} · {x.nome}
            </option>
          ))}
        </UniformSelect>
        <input
          aria-label="Cerca lavorazione"
          className={stile + " flex-1"}
          placeholder="Descrizione o codice regionale"
          value={testo}
          onChange={(e) => {
            scrivi(e.target.value);
            if (!f) vai(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              cerca(testo.trim());
              vai(0);
            }
          }}
        />
        <Button
          type="button"
          onClick={() => {
            cerca(testo.trim());
            vai(0);
          }}
        >
          Cerca
        </Button>
      </div>
      {lombardia && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={opere}
            onChange={(e) => {
              filtra(e.target.checked);
              vai(0);
              cerca(testo.trim());
            }}
          />{" "}
          Solo opere compiute · LOM261.OC
        </label>
      )}
      {fonti.isError && <p role="alert">Fonti regionali non disponibili.</p>}
      {f && (
        <p>
          Prezzi di riferimento per la vendita. Inserisci il costo aziendale in
          Misure e costi. Le voci senza dati sufficienti sono escluse dalla
          selezione.
        </p>
      )}
      {elenco.isError ? (
        <Button type="button" onClick={() => void elenco.refetch()}>
          Riprova ricerca
        </Button>
      ) : elenco.isLoading ? (
        "Caricamento…"
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {totale} risultati · pagina {pagina + 1}
            </span>
            <button
              type="button"
              disabled={!pagina}
              onClick={() => vai(pagina - 1)}
            >
              Precedente
            </button>
            <button
              type="button"
              disabled={(pagina + 1) * PREZZARIO_PAGE_SIZE >= (totale ?? 0)}
              onClick={() => vai(pagina + 1)}
            >
              Successiva
            </button>
          </div>
          <div className="max-h-52 divide-y overflow-y-auto">
            {righe.map((r, i) =>
              r ? (
                <button
                  type="button"
                  className="block w-full p-2 text-left hover:bg-muted"
                  key={i}
                  onClick={() => aggiungi({ ...r, inclusa: true })}
                >
                  + {r.riferimento?.code} {r.nome} · {r.um}{" "}
                  {r.riferimento && r.riferimento.price + " €"}
                </button>
              ) : (
                <p key={i}>
                  {elenco.data?.voci[i]?.codice} · Dati incompleti o unità non
                  utilizzabile
                </p>
              ),
            )}
          </div>
        </>
      )}
    </section>
  );
}

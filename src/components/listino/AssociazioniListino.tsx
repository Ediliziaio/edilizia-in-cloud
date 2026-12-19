import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBundlesList } from "@/hooks/useBundles";
import {
  useFamilyMutations,
  type FamilyUpdate,
} from "@/hooks/useFamilyMutations";
import { useMacrocategorieMutations } from "@/hooks/useListinoMacrocategorie";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AREE_STANDARD,
  areaDiVerticale,
  nomeArea,
} from "@/lib/listino/areeStandard";
import {
  legamiListino,
  modificaLegame,
  type DatiLegami,
  type TariffaListino,
} from "@/lib/listino/associazioni";

interface Props extends DatiLegami {
  companyId: string;
  puoKit: boolean;
  chiudi: () => void;
  apri: (id: string) => void;
  sposta: (f: DatiLegami["prodotti"][number]) => void;
}
export function AssociazioniListino(p: Props) {
  const b = useBundlesList(undefined, p.puoKit);
  const t = useQuery({
    queryKey: ["tariffe-associazioni", p.companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .select("id,nome,unita,unita_fatturazione,prezzo_vendita")
        .eq("company_id", p.companyId)
        .eq("attivo", true)
        .order("nome");
      if (error) throw error;
      return data as TariffaListino[];
    },
  });
  const { updateFamily } = useFamilyMutations();
  const { updateMacrocategoria } = useMacrocategorieMutations();
  return (
    <GestioneLegami
      {...p}
      kit={p.puoKit && !b.isLoading && !b.isError ? b.bundles : undefined}
      tariffe={t.isError ? undefined : t.data}
      errore={!!(p.puoKit && b.isError) || t.isError}
      riprova={() => {
        if (p.puoKit) void b.refetch();
        void t.refetch();
      }}
      salva={async (id, patch, expectedUpdatedAt) => {
        await updateFamily.mutateAsync({ id, patch, expectedUpdatedAt });
      }}
      salvaAree={async (id, verticali_abilitati) => {
        await updateMacrocategoria.mutateAsync({
          id,
          patch: { verticali_abilitati },
        });
      }}
    />
  );
}
type EditorProps = Props & {
  errore: boolean;
  riprova: () => void;
  salva: (id: string, patch: FamilyUpdate, versione: string) => Promise<void>;
  salvaAree: (id: string, aree: string[]) => Promise<void>;
};
export function GestioneLegami(p: EditorProps) {
  const righe = useMemo(
    () => legamiListino(p),
    [p.prodotti, p.kit, p.tariffe, p.linee, p.tipi],
  );
  const [cerca, ricerca] = useState("");
  const [filtro, filtra] = useState("");
  const [tipo, scegliTipo] = useState("");
  const [ids, seleziona] = useState<string[]>([]);
  const [azione, azioneSet] = useState("posa");
  const [valore, tariffa] = useState("");
  const [q, quantita] = useState("1");
  const [aree, setAree] = useState<string[] | null>(null);
  const [busy, attendi] = useState(false);
  const [esito, nota] = useState("");
  const [conferma, chiedi] = useState(false);
  const [anteprima, mostra] = useState("");
  const m = p.tipi.find((t) => t.id === tipo);
  const ambito = righe.filter((r) => !tipo || r.tipo?.id === tipo);
  const visibili = ambito.filter(
    (r) =>
      (!filtro ||
        (filtro === "errori"
          ? r.problemi.length
          : filtro === "kit"
            ? r.collegati.length
            : r.posa === "Nessuna")) &&
      [
        r.f.nome,
        r.f.codice,
        r.tipo?.nome,
        r.linea?.nome,
        ...r.aree,
        r.posa,
        ...r.collegati.map((b) => b.nome),
      ]
        .join(" ")
        .toLowerCase()
        .includes(cerca.trim().toLowerCase()),
  );
  const selezione = visibili.filter((r) => ids.includes(r.f.id));
  const patch = modificaLegame(azione, valore, q);
  const costo = p.tariffe?.find((t) => t.id === valore);
  const riga = righe.find((r) => r.f.id === anteprima);
  const accessori = riga
    ? righe.filter(
        (x) =>
          x.f.id !== riga.f.id &&
          x.tipo?.categoria_tipo === "accessorio" &&
          x.f.attivo &&
          x.tipo.attivo &&
          x.collegati.some((kit) => kit.attivo && riga.collegati.includes(kit)),
      )
    : [];
  function reset() {
    seleziona([]);
    chiedi(false);
    nota("");
    mostra("");
  }
  async function applica() {
    if (busy) return;
    attendi(true);
    try {
      if (aree && m) {
        await p.salvaAree(m.id, aree);
        setAree(null);
        nota("Aree della tipologia aggiornate.");
        return;
      }
      if (!patch) return;
      const falliti: string[] = [];
      for (const { f } of selezione) {
        try {
          if (!f.updated_at || f.company_id !== p.companyId) throw Error();
          await p.salva(f.id, patch, f.updated_at);
        } catch {
          falliti.push(f.id);
        }
      }
      seleziona(falliti);
      nota(
        "Aggiornati " +
          (selezione.length - falliti.length) +
          " di " +
          selezione.length +
          (falliti.length
            ? ". Ricarica e verifica i prodotti non salvati."
            : ""),
      );
    } catch {
      nota("Salvataggio non riuscito. Verifica le associazioni e riprova.");
    } finally {
      attendi(false);
      chiedi(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) p.chiudi();
      }}
    >
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-[1440px] flex-col gap-3 overflow-y-auto p-5">
        <DialogTitle>Associazioni del listino</DialogTitle>
        <DialogDescription>
          Le aree si applicano alla tipologia. Per ogni prodotto puoi gestire la
          posa e la visibilità nei preventivi. I kit mostrano solo i
          collegamenti diretti.
        </DialogDescription>
        {p.errore && (
          <p role="alert">
            Dati parziali. <button onClick={p.riprova}>Riprova</button>
          </p>
        )}
        <fieldset
          disabled={busy || conferma}
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <Input
            aria-label="Ricerca associazioni"
            className="min-w-52 flex-1"
            placeholder="Cerca prodotto, codice, area, kit o tariffa"
            value={cerca}
            onChange={(e) => {
              reset();
              ricerca(e.target.value);
            }}
          />
          <UniformSelect
            aria-label="Tipologia"
            className="h-10 max-w-64 rounded-md border px-3"
            value={tipo}
            onChange={(e) => {
              reset();
              scegliTipo(e.target.value);
              setAree(null);
            }}
          >
            <option value="">Tutte le tipologie</option>
            {p.tipi.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </UniformSelect>
          <UniformSelect
            aria-label="Controlli"
            className="h-10 rounded-md border px-3"
            value={filtro}
            onChange={(e) => {
              reset();
              filtra(e.target.value);
            }}
          >
            <option value="">Tutti i prodotti</option>
            <option value="errori">Da verificare</option>
            <option value="kit" disabled={!p.kit}>
              In un kit
            </option>
            <option value="posa">Senza posa</option>
          </UniformSelect>
          {m && (
            <Button
              variant="outline"
              onClick={() => {
                reset();
                setAree(aree ? null : [...(m.verticali_abilitati ?? [])]);
              }}
            >
              {aree ? "Chiudi aree" : "Gestisci aree"}
            </Button>
          )}
          <span>{visibili.length} prodotti</span>
        </fieldset>
        {m && aree && (
          <fieldset
            disabled={busy || conferma}
            className="rounded-lg border bg-muted/30 p-3 text-sm"
          >
            <strong>
              {m.nome} · {ambito.length} prodotti, anche quelli fuori filtro
            </strong>
            <div className="my-2 flex flex-wrap gap-3">
              {Array.from(
                new Set([
                  ...AREE_STANDARD.map((a) => a.verticale),
                  ...(m.verticali_abilitati ?? []),
                ]),
              ).map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    checked={aree.includes(v)}
                    onChange={() =>
                      setAree(
                        aree.includes(v)
                          ? aree.filter((x) => x !== v)
                          : [...aree, v],
                      )
                    }
                  />{" "}
                  {nomeArea(areaDiVerticale(v) ?? v)}
                </label>
              ))}
            </div>
            {!aree.length && (
              <p className="text-amber-800">
                Nessuna restrizione. La tipologia sarà disponibile per tutte le
                aree.
              </p>
            )}
            <Button
              size="sm"
              disabled={
                JSON.stringify(m.verticali_abilitati ?? []) ===
                JSON.stringify(aree)
              }
              onClick={() => chiedi(true)}
            >
              Verifica modifica aree
            </Button>
          </fieldset>
        )}
        <div className="min-h-36 overflow-auto rounded-lg border">
          <table className="w-full whitespace-nowrap text-left text-xs [&_td]:px-3 [&_td]:py-2.5 [&_th]:p-3">
            <thead className="sticky top-0 bg-slate-100 text-slate-700">
              <tr>
                <th>
                  <input
                    aria-label="Seleziona risultati"
                    type="checkbox"
                    disabled={busy || conferma || !!aree || !visibili.length}
                    checked={
                      !!visibili.length && selezione.length === visibili.length
                    }
                    onChange={(e) =>
                      seleziona(
                        e.target.checked ? visibili.map((r) => r.f.id) : [],
                      )
                    }
                  />
                </th>
                {[
                  "Prodotto",
                  "Tipologia / linea",
                  "Aree abilitate",
                  "Preventivi",
                  "Kit",
                  "Manodopera",
                  "Controlli",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibili.map(
                ({ f, tipo: t, linea, aree: a, collegati, posa, problemi }) => (
                  <tr
                    key={f.id}
                    className={
                      ids.includes(f.id)
                        ? "border-t bg-blue-50"
                        : "border-t hover:bg-muted/40"
                    }
                  >
                    <td>
                      <input
                        aria-label={"Seleziona " + f.nome}
                        type="checkbox"
                        disabled={busy || conferma || !!aree}
                        checked={ids.includes(f.id)}
                        onChange={(e) =>
                          seleziona(
                            e.target.checked
                              ? [...ids, f.id]
                              : ids.filter((x) => x !== f.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <button
                        className="font-medium text-blue-800"
                        disabled={busy || conferma}
                        onClick={() => mostra(f.id)}
                      >
                        {f.nome}
                      </button>
                    </td>
                    <td>
                      {t?.nome ?? "—"}
                      {linea ? " / " + linea.nome : ""}
                    </td>
                    <td>{a.join(", ") || (t ? "Tutte" : "—")}</td>
                    <td>
                      {!f.attivo
                        ? "Inattivo"
                        : !f.mostra_preventivo
                          ? "Nascosto"
                          : t?.attivo === false
                            ? "Tipo inattivo"
                            : "Proposto"}
                    </td>
                    <td>{p.kit ? collegati.length : "—"}</td>
                    <td>{posa}</td>
                    <td
                      className={
                        problemi.length
                          ? "text-amber-800"
                          : "text-muted-foreground"
                      }
                    >
                      {problemi.join(" · ") || "—"}
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
          {!visibili.length && (
            <p className="p-5 text-sm">Nessun prodotto trovato.</p>
          )}
        </div>
        {riga && (
          <div className="rounded-lg border p-3 text-sm">
            {riga.f.immagine_url && (
              <img
                className="mr-3 float-left h-16 w-16 rounded border object-contain"
                src={riga.f.immagine_url}
                alt=""
              />
            )}
            <strong>{riga.f.nome}</strong> · {riga.f.codice}
            <p className="max-h-24 overflow-auto whitespace-pre-line">
              {String(
                riga.f.custom_field_values?.fv_descrizione_pdf ||
                  riga.f.descrizione ||
                  "Descrizione assente",
              )}
            </p>
            <p className="my-2">
              Kit diretti ·{" "}
              {p.kit
                ? riga.collegati
                    .map((b) => b.nome + (b.attivo ? "" : " (inattivo)"))
                    .join(", ") || "Nessuno"
                : "Dati non disponibili"}
            </p>
            {accessori.length > 0 && (
              <p className="mb-2 text-xs">
                Accessori presenti negli stessi kit attivi ·{" "}
                {accessori.map((x) => x.f.nome).join(", ")}. Verifica la
                compatibilità della variante.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy || conferma}
                size="sm"
                onClick={() => p.apri(riga.f.id)}
              >
                Scheda prodotto
              </Button>
              <Button
                disabled={busy || conferma}
                size="sm"
                variant="outline"
                onClick={() => p.sposta(riga.f)}
              >
                Sposta prodotto
              </Button>
              {p.puoKit && riga.f.attivo && (
                <Button size="sm" variant="outline" asChild>
                  <a
                    href={`/azienda/impostazioni/bundle?prodotto=${encodeURIComponent(riga.f.id)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Gestisci kit
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
        {!!selezione.length && !aree && (
          <fieldset
            disabled={busy || conferma}
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <strong>{selezione.length} selezionati</strong>
            <UniformSelect
              aria-label="Azione"
              className="h-9 rounded border px-2"
              value={azione}
              onChange={(e) => azioneSet(e.target.value)}
            >
              <option value="posa">Collega tariffa</option>
              <option value="nessuna">Disattiva posa</option>
              <option value="mostra">Proponi nei preventivi</option>
              <option value="nascondi">Nascondi dai preventivi</option>
            </UniformSelect>
            {azione === "posa" && (
              <>
                <UniformSelect
                  aria-label="Tariffa"
                  value={valore}
                  className="h-9 max-w-80 rounded border px-2"
                  onChange={(e) => tariffa(e.target.value)}
                >
                  <option value="">Scegli tariffa</option>
                  {p.tariffe?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nome} · {t.unita_fatturazione || t.unita}
                    </option>
                  ))}
                </UniformSelect>
                <Input
                  className="w-20"
                  aria-label="Quantità posa"
                  value={q}
                  inputMode="decimal"
                  onChange={(e) => quantita(e.target.value)}
                />
              </>
            )}
            <Button
              size="sm"
              disabled={!patch || (azione === "posa" && !costo)}
              onClick={() => chiedi(true)}
            >
              Verifica modifiche
            </Button>
          </fieldset>
        )}
        {conferma && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            <span className="flex-1">
              {aree
                ? "Modifica tutta la tipologia " +
                  m?.nome +
                  " · " +
                  ambito.length +
                  " prodotti"
                : azione === "posa"
                  ? "Sostituisci la posa su " +
                    selezione.length +
                    " prodotti con " +
                    q +
                    " × " +
                    costo?.nome +
                    ". Verifica le tariffe già incluse nei kit."
                  : "Applica la modifica a " + selezione.length + " prodotti?"}
            </span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => chiedi(false)}
            >
              Annulla
            </Button>
            <Button disabled={busy} onClick={applica}>
              {busy ? "Salvataggio…" : "Conferma"}
            </Button>
          </div>
        )}
        <p role="status" className="text-sm">
          {esito ||
            "Seleziona una tipologia per gestirne le aree o clicca sul nome di un prodotto per vedere i kit."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

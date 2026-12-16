import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "../WorkspaceContext";
import { downloadBlob } from "../api";
import { readingUnits } from "../reader/text-model.js";
import { findEvidence } from "./evidence";
import type { GareDocument } from "../types";

export function CachedEvidence({ documents }: { documents: GareDocument[] }) {
  const { api, member } = useWorkspace();
  const [docId, choose] = useState(documents[0]?.id);
  const doc = documents.find((d) => d.id === docId);
  const [query, edit] = useState("");
  const [terms, setTerms] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reading = useQuery({
    queryKey: [
      "gare",
      member.company_id,
      member.user_id,
      "evidence",
      doc?.id,
      doc?.sha256,
    ],
    enabled: !!doc && terms.length > 0,
    retry: false,
    staleTime: 60000,
    gcTime: 120000,
    queryFn: async () => {
      if (
        !doc || doc.company_id !== member.company_id || doc.category !== "fonte"
      ) throw Error("Fonte non disponibile");
      const { data, error } = await api.client.from("gare_document_texts")
        .select("pages,coverage")
        .eq("company_id", member.company_id).eq("document_id", doc.id).eq(
          "sha256",
          doc.sha256,
        ).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      if (!Array.isArray(data.pages)) throw Error("Lettura incompleta");
      return readingUnits(data.pages, data.coverage ?? {});
    },
  });
  async function suggest() {
    setError("");
    setBusy(true);
    setTerms([]);
    try {
      const result = await api.tool<{ terms: string[] }>("terms", {
        query: query.trim(),
      });
      if (!result.terms?.length) throw Error("Nessuna proposta.");
      setTerms(result.terms);
    } catch {
      setError(
        "Suggerimenti AI gratuiti non disponibili. Usa “Cerca testo” con una parola o una frase.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!documents.length) return null;
  const hits = reading.data && terms.length
    ? findEvidence(reading.data, terms)
    : [];
  return (
    <section className="space-y-3 rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Cerca nei testi già estratti</h3>
      <p>
        Consulta una fonte alla volta. Le citazioni sono estratti da
        ricontrollare sull’originale.
      </p>
      <UniformSelect
        aria-label="Fonte da consultare"
        className="w-full rounded-md border bg-background p-2"
        value={doc?.id ?? ""}
        disabled={busy}
        onChange={(e) => {
          choose(e.target.value);
          setTerms([]);
          setError("");
        }}
      >
        {!doc && <option value="">Scegli una fonte</option>}
        {documents.map((d) => (
          <option key={d.id} value={d.id}>{d.name} · v{d.version}</option>
        ))}
      </UniformSelect>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && query.trim().length >= 2) {
            setError("");
            setTerms([query.trim()]);
          }
        }}
      >
        <Input
          aria-label="Testo da cercare nelle fonti"
          disabled={busy}
          maxLength={200}
          value={query}
          onChange={(e) => {
            edit(e.target.value);
            setTerms([]);
            setError("");
          }}
          placeholder="Es. sopralluogo"
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy || !doc || query.trim().length < 2}>
            Cerca testo
          </Button>
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={suggest}
            disabled={busy || !doc || query.trim().length < 3}
          >
            {busy ? "Ricerca termini…" : "Espandi con AI gratuita"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Solo “Espandi” invia la domanda a OpenRouter per proporre termini. I
          documenti restano nell’app. Evita dati riservati.
        </p>
      </form>
      {error && <p role="alert">{error}</p>}
      {terms.length > 0 && doc && (
        <div className="space-y-3" aria-live="polite">
          <p>Termini cercati · {terms.join(" · ")}</p>
          {reading.isError
            ? (
              <p>
                Errore di lettura.{" "}
                <button className="underline" onClick={() => reading.refetch()}>
                  Riprova
                </button>
              </p>
            )
            : reading.isPending
            ? <p>Consultazione in corso…</p>
            : !reading.data?.length
            ? (
              <p>
                Testo non disponibile per questa versione. Consulta l’originale.
              </p>
            )
            : (
              <>
                {reading.data.some((u) =>
                  !u.available || !u.reading_complete || u.needs_visual_review
                ) && <p>Lettura parziale o da verificare visivamente.</p>}
                <p>
                  {hits.length
                    ? hits.length +
                      " pagine o sezioni trovate. Mostrate le prime 8 per pertinenza."
                    : "Nessuna corrispondenza nel testo disponibile. Verifica gli atti prima di escludere un requisito."}
                </p>
                {hits.slice(0, 8).map((hit) => (
                  <blockquote
                    className="border-l-2 pl-3 break-words"
                    key={hit.key}
                  >
                    <strong>{doc.name} · v{doc.version} · {hit.label}</strong>
                    <p>{hit.snippet}</p>
                  </blockquote>
                ))}
              </>
            )}
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                downloadBlob(await api.blob(doc), doc.name);
              } catch {
                setError("Originale non disponibile. Riprova.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Scarica originale
          </Button>
        </div>
      )}
    </section>
  );
}

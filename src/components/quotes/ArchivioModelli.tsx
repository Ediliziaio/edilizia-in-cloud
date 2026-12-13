import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  contenutoModello,
  ripristinaModello,
} from "@/lib/preventivi/libreriaModelli";
import type { Modello } from "@/lib/preventivi/modelliLavoro";
const tabella = () => supabase.from("computo_modelli_lavoro" as never);
type Versione = { nome: string; versione: number; created_at: string };
export default function ArchivioModelli({
  company,
  modello,
  apri,
}: {
  company: string;
  modello: Modello;
  apri: (m: Modello) => void;
}) {
  const [nome, cambia] = useState("");
  const [attivo, attendi] = useState(false);
  const elenco = useQuery({
    queryKey: ["versioni-modello", company],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const righe: Versione[] = [];
      for (let i = 0; ; i += 250) {
        const { data, error } = await tabella()
          .select("nome,versione,created_at")
          .eq("company_id", company)
          .order("nome")
          .order("versione", { ascending: false })
          .range(i, i + 249)
          .abortSignal(signal);
        if (error) throw error;
        righe.push(...(data as unknown as Versione[]));
        if (data.length < 250) return righe;
      }
    },
  });
  const titolo = nome.trim();
  const ultima = elenco.data?.find(
    (v) => v.nome.toLowerCase() === titolo.toLowerCase(),
  );
  async function salva() {
    const contenuto = contenutoModello.safeParse(modello);
    if (!contenuto.success) {
      toast.error(
        "Verifica nomi, misure e importi. Il modello deve avere da 1 a 200 voci.",
      );
      return;
    }
    attendi(true);
    try {
      const { error } = await tabella().insert({
        company_id: company,
        nome: ultima?.nome ?? titolo,
        versione: (ultima?.versione ?? 0) + 1,
        contenuto: contenuto.data,
      } as never);
      if (error) {
        if (["23505", "PT409"].includes(error.code)) {
          toast.error(
            "Versione già salvata. Controlla la cronologia prima di riprovare.",
          );
          return;
        }
        throw error;
      }
      toast.success("Versione salvata nella libreria aziendale");
    } catch {
      toast.error("Salvataggio non confermato. Controlla la cronologia.");
    } finally {
      await elenco.refetch();
      attendi(false);
    }
  }
  async function carica(v: Versione) {
    attendi(true);
    try {
      const { data, error } = await tabella()
        .select("contenuto")
        .eq("company_id", company)
        .eq("nome", v.nome)
        .eq("versione", v.versione)
        .single();
      if (error) throw error;
      apri(
        ripristinaModello(
          v.nome + " · v" + v.versione,
          (data as unknown as { contenuto: unknown }).contenuto,
        ),
      );
      cambia(v.nome);
    } catch {
      toast.error("Versione non disponibile o dati incompatibili.");
    } finally {
      attendi(false);
    }
  }
  if (elenco.isError)
    return (
      <Button type="button" onClick={() => void elenco.refetch()}>
        Libreria aziendale non disponibile. Riprova
      </Button>
    );
  return (
    <fieldset
      disabled={attivo || elenco.isFetching}
      className="space-y-2 rounded-md border p-3 text-sm"
    >
      <p>
        Salva voci e misure per la tua azienda. Rimuovi eventuali dati del
        cliente dalle descrizioni. Margini e sconti si impostano a ogni
        utilizzo.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          maxLength={100}
          aria-label="Nome del modello aziendale"
          placeholder="Nome del modello aziendale"
          className="min-w-0 flex-1 rounded border p-2"
          value={nome}
          onChange={(e) => cambia(e.target.value)}
        />
        <Button type="button" disabled={!titolo} onClick={() => void salva()}>
          {ultima
            ? "Salva versione " + (ultima.versione + 1)
            : "Salva nuovo modello"}
        </Button>
      </div>
      <div className="max-h-44 overflow-y-auto">
        {elenco.data?.map((v) => (
          <button
            type="button"
            key={v.nome + "/" + v.versione}
            className="block w-full border-b py-2 text-left hover:bg-muted"
            onClick={() => void carica(v)}
          >
            Apri {v.nome} · v{v.versione} ·{" "}
            {new Date(v.created_at).toLocaleDateString("it-IT")}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { chiaviPiano } from "@/hooks/useGeneralePiano";
import { ALIQUOTE_IVA, lordoDi } from "@/lib/orders/generali/pianoIva";
import type { VocePiano } from "@/lib/orders/generali/pianoConti";

export function IvaVendite({ voci, versione }: { voci: VocePiano[]; versione: string }) {
  const [aperto, apri] = useState(false);
  const mancanti = voci.filter((v) => v.tipo === "ricavo" && v.categoria === "vendite" && v.aliquotaIva == null);
  if (!mancanti.length) return null;
  return (
    <details className="rounded-lg border p-3 text-sm" onToggle={(e) => apri(e.currentTarget.open)}>
      <summary className="piano-apri cursor-pointer">Completa IVA vendite · {mancanti.length} voci senza aliquota</summary>
      {aperto && <Scelta key={versione} voci={mancanti} versione={versione} />}
    </details>
  );
}

function Scelta({ voci, versione }: { voci: VocePiano[]; versione: string }) {
  const qc = useQueryClient();
  const [aliquota, imposta] = useState("");
  const [ids, seleziona] = useState(() => voci.map((v) => v.id));
  const [attesa, attendi] = useState(false);
  const scelte = voci.filter((v) => ids.includes(v.id));
  const salva = async () => {
    if (
      !aliquota ||
      !scelte.length ||
      !window.confirm(
        "Confermi IVA al " +
          aliquota +
          "% sulle " +
          scelte.length +
          " voci selezionate? Gli imponibili restano invariati.",
      )
    )
      return;
    attendi(true);
    try {
      const { data, error } = await supabase
        .from("generale_piano_voci")
        .update({ aliquota_iva: Number(aliquota) })
        .eq("versione_id", versione)
        .eq("tipo", "ricavo")
        .eq("categoria", "vendite")
        .is("aliquota_iva", null)
        .in(
          "id",
          scelte.map((v) => v.id),
        )
        .select("id");
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: chiaviPiano.voci(versione) });
      if (data.length !== scelte.length)
        toast.warning("Aggiornate " + data.length + " voci. Verifica quelle modificate nel frattempo.");
      else toast.success("Aliquote salvate");
    } catch {
      toast.error("Salvataggio IVA non riuscito. Verifica le voci e riprova.");
    } finally {
      attendi(false);
    }
  };
  return (
    <fieldset disabled={attesa} className="mt-2 space-y-2">
      <select
        aria-label="Aliquota sulle vendite selezionate"
        className="rounded border bg-background p-2"
        value={aliquota}
        onChange={(e) => imposta(e.target.value)}
      >
        <option value="">Scegli aliquota</option>
        {ALIQUOTE_IVA.map((a) => (
          <option key={a} value={a}>
            {a}%
          </option>
        ))}
      </select>
      <div className="max-h-60 overflow-auto">
        {voci.map((v) => (
          <label key={v.id} className="flex items-center gap-2 border-b py-2">
            <input
              type="checkbox"
              checked={ids.includes(v.id)}
              onChange={(e) => seleziona(e.target.checked ? [...ids, v.id] : ids.filter((id) => id !== v.id))}
            />
            {v.descrizione || "Vendita " + v.ordine} · {v.importo.toLocaleString("it-IT")} €
            {aliquota &&
              ids.includes(v.id) &&
              " → " + lordoDi(v.importo, Number(aliquota)).toLocaleString("it-IT") + " €"}
          </label>
        ))}
      </div>
      <button
        className="rounded bg-gradient-to-br from-orange-500 to-eic-amber px-3 py-2 text-white disabled:opacity-50"
        type="button"
        disabled={!aliquota || !scelte.length}
        onClick={salva}
      >
        Applica alle voci selezionate ({scelte.length})
      </button>
    </fieldset>
  );
}

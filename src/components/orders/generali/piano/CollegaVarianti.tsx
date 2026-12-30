import { useState } from "react";
import { toast } from "sonner";
import { useModificaVoce } from "@/hooks/useGeneralePiano";
import { compatibile, idVariante, importoExtra, riferimentoVariante } from "@/lib/orders/generali/collegamentiVarianti";
import type { DatiVarianti } from "@/lib/orders/generali/varianti";
import type { riconciliaExtra } from "@/lib/orders/generali/collegamentiVarianti";
import type { PianoCalcolato, VocePiano } from "@/lib/orders/generali/pianoConti";
import { dataBreve, euro, nomeMese } from "./formato";

export function CollegaVarianti({ dati, voci, generale, versione, modifica, riscontro, piano }: {
  riscontro?: ReturnType<typeof riconciliaExtra> | null; piano?: PianoCalcolato;
  dati: DatiVarianti; voci: VocePiano[]; generale: string; versione: string; modifica: boolean;
}) {
  const salva = useModificaVoce(generale, versione);
  const [scelte, scegli] = useState<Record<string, string>>({});
  const accettate = dati.varianti.filter(v => v.stato === "accettata");
  const collegate = voci.filter(v => idVariante(v));
  const aggiorna = async (voce: VocePiano, id: string, collega: boolean) => {
    const tag = riferimentoVariante(id);
    const nota = collega ? [voce.nota, tag].filter(Boolean).join(" ") : voce.nota?.replace(tag, "").trim();
    if (nota && nota.length > 2000) return toast.error("Nota troppo lunga. Abbreviala prima di collegare la voce.");
    try {
      await salva.mutateAsync({ id: voce.id, modifica: { nota: nota || null }, notaOriginale: voce.nota });
      scegli({});
      toast.success(collega ? "Voce collegata" : "Collegamento rimosso");
    } catch { toast.error("Collegamento non salvato. Ricarica le voci e riprova."); }
  };
  if (!accettate.length && !collegate.length) return null;
  return <details className="rounded-lg border bg-card p-3 text-sm">
    <summary className="piano-apri cursor-pointer font-medium">Varianti e calendario · {accettate.length} {accettate.length === 1 ? "accettata" : "accettate"}</summary>
    <p className="my-2">Usa una voce dedicata per ogni incasso e costo, con lo stesso importo e il mese previsto. Collega solo importi già compresi nella voce. Il piano userà quella voce una sola volta e ne seguirà le registrazioni.</p>
    {riscontro && piano && [...riscontro.documenti].map(([id,titolo]) => {
      const r = [...piano.confronto.ricavi, ...piano.confronto.costi].find(x => x.voce?.id === id);
      if (!r) return null;
      return <div key={id} className="my-2 rounded-md bg-muted/40 p-3">
        <strong>{titolo} · {r.tipo} · {riscontro.automatiche.has(id) ? "abbinamento automatico" : "collegamento manuale"}</strong>
        <p>Registrato {euro(r.reale)} · {r.tipo === "costo" ? "pagato" : "incassato"} {euro(piano.pagatoNoto ? r.pagato : null)} · a finire {euro(r.aFinire)}</p>
        {r.righe.length > 0 && <details className="mt-1">
          <summary className="piano-apri cursor-pointer">Registrazioni · {r.righe.length}</summary>
          {r.righe.map(x => <p key={x.id} className="break-words text-xs">{x.descrizione} · {euro(x.importo)} · {r.tipo === "costo" ? "pagato" : "incassato"} {euro(piano.pagatoNoto ? x.pagato : null)} {x.pagatoIl && dataBreve(x.pagatoIl)}</p>)}
        </details>}
      </div>;
    })}
    {!!riscontro?.dubbi.length && <p role="alert">Verifica le attribuzioni di {riscontro.dubbi.join(", ")} prima di usare la stima.</p>}
    {!modifica && <p>Per modificare i collegamenti serve una bozza modificabile.</p>}
    {collegate.map(v => {
      const id = idVariante(v)!;
      const extra = accettate.find(a => a.id === id);
      const valida = extra && compatibile(v, extra) && collegate.filter(x => idVariante(x) === id && x.tipo === v.tipo).length === 1;
      return <p key={v.id} className="border-t py-2">{extra?.titolo ?? "Variante non attiva"} · {v.descrizione} · {euro(v.importo)} · {valida ? nomeMese(v.mese) : "Collegamento da verificare"}
        {modifica && <button className="ml-3 underline" type="button" disabled={salva.isPending} onClick={() => aggiorna(v,id,false)}>Scollega</button>}</p>;
    })}
    {accettate.flatMap(a => (["ricavo","costo"] as const).map(tipo => {
      const importo = importoExtra(a,tipo);
      if (importo === 0 || voci.some(v => v.tipo === tipo && riscontro?.automatiche.get(v.id) === a.id) || collegate.some(v => idVariante(v) === a.id && v.tipo === tipo)) return null;
      const chiave = a.id + tipo;
      const diretti = riscontro?.diretti.get(chiave);
      if (diretti) return <div key={chiave} className="border-t py-2">
        <strong>{a.titolo} · {tipo} · documenti fuori piano</strong>
        {diretti.map(r => {
          const registrata = piano && [...piano.confronto.ricavi, ...piano.confronto.costi]
            .flatMap(x => x.righe).find(x => x.id === r.id);
          return <p key={r.id}>{r.descrizione} · {euro(r.importo)} · {tipo === "costo" ? "pagato" : "incassato"} {euro(piano?.pagatoNoto ? registrata?.pagato ?? null : null)}</p>;
        })}
        <p>Ancora da registrare {euro(riscontro?.residui.get(chiave) ?? null)}</p>
      </div>;
      const opzioni = voci.filter(v => v.tipo === tipo && !idVariante(v) && !riscontro?.automatiche.has(v.id) && compatibile(v,a));
      const scelta = opzioni.find(v => v.id === scelte[chiave]);
      const titolo = a.titolo + " · " + tipo;
      return <div key={chiave} className="flex flex-wrap items-center gap-2 border-t py-2">
        <strong>{titolo} · {euro(importo)}</strong>
        {importo == null ? "Completa l’importo nella variante" : importo < 0 ? "Riduzione da riconciliare separatamente" :
          !opzioni.length ? "Serve una voce datata di pari importo" : modifica && <>
            <select aria-label={titolo} className="max-w-full rounded border bg-background p-2" value={scelta?.id ?? ""}
              onChange={e => scegli({...scelte,[chiave]:e.target.value})}>
              <option value="">Scegli una voce…</option>
              {opzioni.map(v => <option key={v.id} value={v.id}>{v.descrizione} · {nomeMese(v.mese)}</option>)}
            </select>
            <button type="button" disabled={!scelta || salva.isPending} className="underline disabled:opacity-50" onClick={() => scelta && aggiorna(scelta,a.id,true)}>Collega</button>
          </>}
      </div>;
    }))}
  </details>;
}

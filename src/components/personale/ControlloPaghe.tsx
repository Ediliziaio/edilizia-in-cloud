import { PrimaNotaConsulente } from "./PrimaNotaConsulente";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { controlloPaghe, residuoPaga, type DocumentoPaga, type Paga } from "@/lib/paghe/controlloPaghe";
import type { RigaF24 } from "@/lib/paghe/riepilogoF24";

const valore = (c: number) => Number.isFinite(c) ? formatCurrency(c / 100) : "Da verificare";

export function ControlloPaghe({ versamentoId, companyId, anno, mese, righe }: {
  versamentoId: string; companyId: string; anno: number; mese: number; righe: RigaF24[];
}) {
  const [analizza, setAnalizza] = useState(false);
  const verifica = useQuery({
    queryKey: ["f24-versamenti", companyId, "controllo-paghe", anno, mese],
    gcTime: 0,
    queryFn: async () => {
      const [p,d] = await Promise.all([
        supabase.from("hr_cedolini").select("id,lordo,netto,contributi_dipendente,contributi_datore,ritenute_irpef", {count:"exact"})
          .eq("company_id",companyId).eq("anno",anno).eq("mese",mese).in("stato",["emesso","pagato"]),
        supabase.from("hr_paghe_documenti").select("cedolino_id,cassa:dati->cassaEdile->>contributo,irpef:dati->>ritenute_irpef" as string, {count:"exact"})
          .eq("company_id",companyId).eq("anno",anno).eq("mese",mese).eq("tipo","cedolino").is("sostituito_da",null),
      ]);
      if (p.error || d.error || p.count !== p.data.length || d.count !== d.data.length) throw new Error("Dati paghe incompleti");
      return { paghe: p.data as Paga[], documenti: d.data as unknown as DocumentoPaga[] };
    },
  });
  const dettaglio = useQuery({
    queryKey: ["f24-versamenti", companyId, "trattenute", anno, mese, verifica.dataUpdatedAt],
    enabled: analizza && !!verifica.data?.paghe.length && !verifica.isError,
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const paghe = verifica.data!.paghe;
      const { data, error } = await supabase.from("hr_paghe_documenti")
        .select("cedolino_id,file_path").eq("company_id",companyId).eq("anno",anno).eq("mese",mese)
        .eq("tipo","cedolino").eq("per_dipendente",true).is("sostituito_da",null).not("cedolino_id","is",null);
      if (error || data.length !== paghe.length) throw new Error("Archivio incompleto");
      const { righePerPagina } = await import("@/lib/paghe/pdfBustePaga");
      const { dettaglioTrattenute, paginaArchivio, raggruppaPagine } = await import("@/lib/paghe/lettoreBustePaga");
      const totale = { voci: 0, addizionali: 0, attuale: 0, precedente: 0 };
      for (const p of paghe) {
        signal.throwIfAborted();
        const doc = data.find(d => d.cedolino_id === p.id);
        if (!doc?.file_path?.startsWith(companyId + "/")) throw new Error("Documento non disponibile");
        const file = await supabase.storage.from("buste-paga").download(doc.file_path);
        if (file.error) throw file.error;
        const pagine = await righePerPagina(new Uint8Array(await file.data.arrayBuffer()));
        const buste = raggruppaPagine(pagine.map(paginaArchivio));
        if (buste.length !== 1 || buste[0].tipo !== "cedolino" || buste[0].netto !== p.netto ||
            buste[0].anno !== anno || buste[0].mese !== mese) throw new Error("Verifica periodo o netto");
        const dati = dettaglioTrattenute(pagine[pagine.length - 1], residuoPaga(p));
        if (!dati) throw new Error("Verifica dettaglio");
        totale.voci += dati.voci;
        totale.addizionali += dati.addizionali;
        totale.attuale += dati.attuale;
        totale.precedente += dati.precedente;
      }
      return totale;
    },
  });
  if (verifica.isLoading) return <p role="status">Verifica paghe in corso…</p>;
  if (verifica.isError || !verifica.data?.paghe.length) return <p>Confronto non disponibile. Verifica le paghe emesse e i permessi.</p>;
  const { paghe, documenti } = verifica.data;
  const v = controlloPaghe(paghe, documenti, righe);
  return <section className="space-y-2 rounded-md border bg-background p-3">
    <h4 className="font-medium">Paghe del mese · {paghe.length} cedolini emessi o pagati</h4>
    <div className="grid gap-2 sm:grid-cols-2">
      <span>Contributi al netto della Cassa Edile · {valore(v.quotaInps)}</span>
      <span>Cassa Edile in busta · {valore(v.edile)}</span>
      <span>DM10 del modello · {valore(v.dm10)}</span>
      <span>Gestione separata CXX · {valore(v.cxx)}</span>
      <span>IRPEF dipendenti · {valore(v.irpef)}</span>
      <span>Ritenute su {v.esterni} documenti senza cedolino collegato · {valore(v.ritenuteEsterne)}</span>
    </div>
    {v.differenza !== 0 && <p className="text-amber-800">Contributi dipendenti e datore al netto della Cassa Edile meno DM10 · {valore(v.differenza)}</p>}
    {(v.righeResidue > 0 || !Number.isFinite(v.residuo)) && <p className="text-amber-800">Altre trattenute da dettagliare · {valore(v.residuo)}. Controlla il prospetto del consulente per distinguere le singole voci.</p>}
    {!analizza && <Button variant="outline" size="sm" onClick={() => setAnalizza(true)}>Verifica trattenute dai PDF archiviati</Button>}
    {dettaglio.isFetching ? <p role="status">Lettura locale dei cedolini…</p> : dettaglio.isError ?
      <p role="alert">Dettaglio incompleto o diverso dai cedolini. Controlla gli originali. <Button variant="link" onClick={() => void dettaglio.refetch()}>Riprova</Button></p> :
      dettaglio.data && <p>Trattenute da voci {valore(dettaglio.data.voci)} · Addizionali {valore(dettaglio.data.addizionali)} · Arrotondamenti netti {valore(dettaglio.data.precedente - dettaglio.data.attuale)}</p>}
    <p className="text-xs text-muted-foreground">Confronto tra i dati visibili del mese e questo singolo F24. Se ci sono più modelli, verifica anche gli altri versamenti.</p>
  <PrimaNotaConsulente versamentoId={versamentoId} key={[companyId,anno,mese,righe[0]?.id].join("-")} companyId={companyId} anno={anno} mese={mese} righe={righe}
      netti={paghe.reduce((s,p)=>s+(p.netto==null?NaN:Math.round(p.netto*100)),0)} />
  </section>;
}

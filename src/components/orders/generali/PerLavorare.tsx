// src/components/orders/generali/PerLavorare.tsx
// «Per lavorare ti manca…»: le cose senza le quali una parte del flusso si ferma (operai o
// ditte per i rapportini, clienti per prenotare le unità, dati per fatturare). Compare solo se
// manca qualcosa; si può nascondere (per chi guarda, su questo dispositivo).
import { useState } from "react";
import { usePrerequisitiGenerale } from "@/hooks/useCommesseGenerali";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { mancanzeOperazione } from "@/lib/orders/generali/prerequisiti";
import { RigaDaFare } from "@/components/orders/generali/design/RigaDaFare";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// L'azione dice cosa fare, come nelle altre righe di «Da fare» (07/12/2026): prima il
// collegamento era «i clienti →», in minuscolo e senza verbo.
const AZIONE: Record<string, string> = {
  squadra: "Aggiungi operai o ditte",
  clienti: "Aggiungi i clienti",
  fatturazione: "Completa i dati per fatturare",
};

const chiave = (id: string, cosa: string) => `generale-per-lavorare-nascosta:${id}:${cosa}`;
const leggiNascosta = (k: string) => {
  try { return localStorage.getItem(k) === "1"; } catch { return false; }
};

export function PerLavorare({ riepilogo }: { riepilogo: RiepilogoGenerale }) {
  const t = useT();
  const g = riepilogo.generale;
  const { data } = usePrerequisitiGenerale(g.id);
  const mancanze = mancanzeOperazione(data ?? null, g.modello);
  // Nascosta per quell'elenco: se manca qualcos'altro, ricompare.
  const k = chiave(g.id, mancanze.map((m) => m.id).join(","));
  const [nascosta, setNascosta] = useState<string | null>(null);
  if (!mancanze.length || nascosta === k || leggiNascosta(k)) return null;
  const nascondi = () => {
    try { localStorage.setItem(k, "1"); } catch { /* resta nascosta fino al prossimo caricamento */ }
    setNascosta(k);
  };
  // Una riga come il resto di «Da fare» (07/12/2026): prima era un riquadro giallo a parte.
  return (
    <RigaDaFare
      titolo={t("Per lavorare ti mancano {cose}", { cose: mancanze.map((m) => m.cosa).join(" e ") })}
      testo={mancanze.map((m) => m.perche).join(" ")}
      azioni={mancanze.map((m) => ({ etichetta: AZIONE[m.id] ? t(AZIONE[m.id]) : m.cosa, a: m.percorso, titolo: m.perche }))}
      onNascondi={nascondi}
    />
  );
}

import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ConfermaContoFattura } from "@/components/fatturazione/ConfermaContoFattura";
import { SelettoreContoPiano } from "@/components/fatturazione/SelettoreContoPiano";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { etichettaCategoria } from "@/lib/fatturazione/contoPerRiga";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

interface FornitoreSenzaConto { nome: string | null; fattura_id: string; collegato: boolean; fatture: number; importo: number; categorie: string[] }
interface CostiSenzaContoEsito { fatture: number; importo: number; fornitori: FornitoreSenzaConto[] }
const api = supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string } | null }> };
const PRIMI = 10;

/**
 * I costi finiti su «Acquisto materiali» solo perché nessuno ha scelto il conto, per fornitore e dal più
 * pesante. Niente si sposta da solo: si sceglie il conto e la conferma è quella della fattura.
 */
export function CostiSenzaConto({ companyId, anno, conti, puoScrivere = true }: { companyId: string; anno: number; conti: ContoContabile[]; puoScrivere?: boolean }) {
  const t = useT();
  const [tutti, setTutti] = useState(false);
  const [scelta, setScelta] = useState<{ fattura: string; conto: ContoContabile } | null>(null);
  const lettura = useQuery({
    queryKey: ["contabilita-generale", companyId, "costi-senza-conto", anno],
    queryFn: async () => {
      const { data, error } = await api.rpc("contabilita_costi_senza_conto", { p_company: companyId, p_anno: anno });
      if (error) throw error;
      return data as CostiSenzaContoEsito;
    },
  });
  if (lettura.isError) return <p role="alert" className="text-sm">{t("Costi senza conto non caricati.")} <Button variant="link" size="sm" onClick={() => void lettura.refetch()}>{t("Riprova")}</Button></p>;
  const dati = lettura.data;
  if (!dati || dati.fornitori.length === 0) return null;
  // «always»: in italiano 4000 resterebbe senza il punto delle migliaia.
  const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
  const costi = conti.filter(c => c.natura === "costo" && c.movimentabile && c.attivo);
  const righe = tutti ? dati.fornitori : dati.fornitori.slice(0, PRIMI);
  return <>
    <AvvisoInRiga largo testo={<>{t("Conto da scegliere")} · {t("{n} fatture", { n: dati.fatture })}</>}>
    <p className="font-semibold">{t("Conto da scegliere: {n} fatture, {importo} registrati come «Acquisto materiali»", { n: dati.fatture, importo: euro(dati.importo) })}</p>
    {puoScrivere && <p className="text-xs text-muted-foreground">{t("Nessuno ha scelto il conto di queste fatture. Sceglilo per fornitore: prima di salvare vedi quali fatture cambiano.")}</p>}
    <ul className="divide-y">
      {righe.map(f => <li key={f.fattura_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="min-w-0">
          <span className="font-medium">{f.nome || "—"}</span>
          <span className="block text-xs text-muted-foreground">
            {t("{n} fatture", { n: f.fatture })} · {euro(f.importo)}{f.categorie.length > 0 ? ` · ${f.categorie.map(etichettaCategoria).join(", ")}` : ""}
          </span>
        </span>
        {puoScrivere && <SelettoreContoPiano conti={costi} etichetta={t("Scegli il conto")} scegli={c => setScelta({ fattura: f.fattura_id, conto: costi.find(x => x.id === c.id)! })} />}
      </li>)}
    </ul>
    {dati.fornitori.length > PRIMI && <Button variant="link" size="sm" className="px-0" onClick={() => setTutti(v => !v)}>
      {tutti ? t("Mostra meno") : t("Mostra tutti ({n})", { n: dati.fornitori.length })}
    </Button>}
    </AvvisoInRiga>
    {/* Fuori dal dettaglio: quando si apre la conferma il dettaglio si chiude, lei resta. */}
    {scelta && <ConfermaContoFattura companyId={companyId} fatturaId={scelta.fattura} conto={scelta.conto} onClose={() => setScelta(null)}
      onSaved={() => { setScelta(null); void lettura.refetch(); }} />}
  </>;
}

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useContiPrimaNota, type ContoPrimaNota } from "@/hooks/useContiPrimaNota";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Con cosa si è pagata una fattura ricevuta (11/12/2026): metodo e conto. Prima «Segna
 * pagata» chiedeva solo la data e il movimento nasceva «Conto non indicato», sempre
 * «bonifico»: la riconciliazione non sapeva su quale conto cercarlo. Ora il conto si
 * sceglie (se ce n'è uno solo è già scelto) e il metodo viene dalla rata.
 * Vedi docs/pagamenti-fornitori-logica-di-avvio.md.
 */

export const METODI_RICEVUTA = [
  { valore: "bonifico", etichetta: "Bonifico" },
  { valore: "riba", etichetta: "RiBa" },
  { valore: "rid", etichetta: "RID" },
  { valore: "carta", etichetta: "Carta" },
  { valore: "contanti", etichetta: "Contanti" },
  { valore: "assegno", etichetta: "Assegno" },
  { valore: "altro", etichetta: "Altro" },
] as const;

export interface PagamentoScelto {
  metodo: string;
  contoBanca: string | null;
  contoLiquidita: string | null;
}

/** Il metodo scritto sulle rate della fattura, se è uno solo. */
export function useMetodoRate(fatturaId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["fattura-ricevuta-metodo-rate", fatturaId],
    enabled: enabled && !!fatturaId,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.from("rate_fornitori").select("metodo").eq("fattura_ricevuta_id", fatturaId!);
      if (error) throw error;
      const metodi = new Set((data ?? []).map((r: { metodo: string | null }) => r.metodo).filter(Boolean));
      return metodi.size === 1 ? [...metodi][0] as string : null;
    },
    staleTime: 30_000,
  });
}

/** I conti adatti al metodo: la cassa per i contanti, gli altri per tutto il resto. */
export function contiPerMetodo(conti: readonly ContoPrimaNota[], metodo: string): ContoPrimaNota[] {
  return conti.filter((c) => {
    const cassa = c.cassa ?? (!c.bank_account_id && /\bcassa\b/i.test(c.account_label));
    return metodo === "contanti" ? cassa : !cassa;
  });
}

/** Il pagamento da mandare, o null se manca il conto che serve. */
export function pagamentoCompleto(metodo: string, conto: ContoPrimaNota | undefined, disponibili: number): PagamentoScelto | null {
  if (!conto && disponibili > 0) return null;
  return { metodo, contoBanca: conto?.bank_account_id ?? null, contoLiquidita: conto?.conto_liquidita_id ?? null };
}

export function SceltaPagamentoRicevuta({
  companyId, metodo, onMetodo, conto, onConto, idPrefisso = "pagamento-ricevuta",
}: {
  companyId: string | undefined;
  metodo: string;
  onMetodo: (m: string) => void;
  /** `valore` del conto scelto, '' se nessuno. */
  conto: string;
  onConto: (c: string) => void;
  idPrefisso?: string;
}) {
  const t = useT();
  const conti = useContiPrimaNota(companyId);
  const disponibili = contiPerMetodo(conti.data ?? [], metodo);
  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor={`${idPrefisso}-metodo`}>{t("Metodo di pagamento")}</Label>
        <OfficeSelect id={`${idPrefisso}-metodo`} label={t("Metodo di pagamento")} value={metodo}
          onValueChange={(v) => { onMetodo(v); onConto(""); }}
          options={METODI_RICEVUTA.map((m) => ({ value: m.valore, label: t(m.etichetta) }))} />
        {metodo === "riba" && (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("La RiBa la chiude la distinta della banca: segnala a mano solo se la banca non è collegata.")}
          </p>
        )}
      </div>
      {conti.isFetching && !conti.data ? (
        <p role="status" className="text-xs">{t("Caricamento conti…")}</p>
      ) : disponibili.length > 0 ? (
        <div>
          <Label htmlFor={`${idPrefisso}-conto`}>{t("Conto del pagamento")}</Label>
          <OfficeSelect id={`${idPrefisso}-conto`} label={t("Conto del pagamento")} value={conto}
            onValueChange={onConto}
            options={[{ value: "", label: t("Scegli il conto effettivo…") }, ...disponibili.map((c) => ({ value: c.valore, label: c.etichetta }))]} />
          {!conto && <p className="mt-1 text-xs text-muted-foreground">{t("Scegli il conto da cui è partito il pagamento.")}</p>}
        </div>
      ) : metodo === "contanti" ? (
        <p className="text-xs text-muted-foreground">{t("Il movimento sarà registrato in cassa.")}</p>
      ) : null}
    </div>
  );
}

/** Il conto effettivo: quello scelto, o l'unico possibile. */
export function useContoEffettivo(companyId: string | undefined, metodo: string, scelto: string) {
  const conti = useContiPrimaNota(companyId);
  const disponibili = contiPerMetodo(conti.data ?? [], metodo);
  const valore = scelto || (disponibili.length === 1 ? disponibili[0].valore : "");
  return { valore, conto: disponibili.find((c) => c.valore === valore), disponibili: disponibili.length, pronto: !!conti.data };
}

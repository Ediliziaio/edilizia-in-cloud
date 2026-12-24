/**
 * Impostazioni → Automazioni, «Da fare», in cima alla pagina: tutto quello che gli automatismi lasciano
 * a una persona, in un elenco solo. Un numero per cosa e il pulsante che ci porta. I numeri a zero non
 * si mostrano; se la lettura fallisce lo dice. Conteggi da `acquisti_da_fare` (migrazione
 * 20290404307000) e dagli esiti di banca, bollette e fornitori (`attesa`).
 */
import { useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { useUltimoEsitoTesoreria } from "@/hooks/useUltimoEsitoTesoreria";
import { useUltimoEsitoBollette } from "@/hooks/useUltimoEsitoBollette";
import { useUltimoEsitoFornitoriDalleFatture } from "@/hooks/useUltimoEsitoFornitoriDalleFatture";
import { VerificaCollegamentiDialog } from "@/components/acquisti/VerificaCollegamentiDialog";
import { AbbinaPerFornitoreDialog } from "@/components/acquisti/AbbinaPerFornitoreDialog";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface DaFare {
  proposte: number;
  da_ricontrollare: number;
  fornitori_senza_tipo: number;
  fatture_senza_fornitore: number;
  fatture_senza_identificativo: number;
}

export function useDaFareAcquisti(companyId: string) {
  return useQuery({
    // «riassunto»: la chiave corta è di useAcquistiDaOrdinare, che ci tiene l'elenco dei materiali. Con la stessa
    // chiave chi passava da qui a «Ordini e Acquisti» trovava la pagina rotta (24/12/2026).
    queryKey: ["acquisti-da-fare", companyId, "riassunto"],
    enabled: !!companyId,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<DaFare> => {
      const { data, error } = await db.rpc("acquisti_da_fare", { p_company: companyId });
      if (error) throw error;
      return data as DaFare;
    },
  });
}

/** Quello che aspetta fuori dagli acquisti: movimenti di banca, bollette, fornitori da aggiungere. */
export interface AltreAttese { movimenti?: number; bollette?: number; cedenti?: number }

interface Voce {
  chiave: "proposte" | "da_ricontrollare" | "movimenti" | "bollette" | "fornitori_senza_tipo" | "fatture_con_identificativo" | "fatture_senza_identificativo";
  numero: number;
  testo: string;
  /** Una riga in più, col suo numero al posto di {n}. */
  nota?: { testo: string; n: number };
}

/**
 * Le voci da mostrare, nell'ordine in cui conviene farle. Esportata per i test.
 * `aperta`: la voce con la finestra aperta resta anche a zero, altrimenti sparirebbe la finestra con lei.
 */
export function vociDaFare(d: DaFare, altre: AltreAttese = {}, aperta: Voce["chiave"] | null = null): Voce[] {
  const cedenti = altre.cedenti ?? 0;
  // Un cedente fuori rubrica ha almeno una fattura senza fornitore: è la stessa voce, non un'altra.
  const conId = Math.max(d.fatture_senza_fornitore - d.fatture_senza_identificativo, 0);
  const voci: Voce[] = [
    { chiave: "proposte", numero: d.proposte, testo: d.proposte === 1 ? "collegamento proposto da confermare" : "collegamenti proposti da confermare" },
    { chiave: "movimenti", numero: altre.movimenti ?? 0, testo: altre.movimenti === 1 ? "movimento di banca certo, da confermare" : "movimenti di banca certi, da confermare" },
    { chiave: "bollette", numero: altre.bollette ?? 0, testo: altre.bollette === 1 ? "bolletta da sistemare" : "bollette da sistemare" },
    {
      chiave: "da_ricontrollare",
      numero: d.da_ricontrollare,
      testo: d.da_ricontrollare === 1 ? "fattura agganciata a un ordine per solo importo, da ricontrollare" : "fatture agganciate a un ordine per solo importo, da ricontrollare",
    },
    { chiave: "fornitori_senza_tipo", numero: d.fornitori_senza_tipo, testo: d.fornitori_senza_tipo === 1 ? "fornitore senza tipo" : "fornitori senza tipo" },
    {
      chiave: "fatture_con_identificativo",
      numero: conId,
      testo: conId === 1 ? "fattura senza fornitore (estero, P.IVA non valida o doppione in rubrica)" : "fatture senza fornitore (estero, P.IVA non valida o doppione in rubrica)",
      ...(cedenti > 0 ? { nota: { testo: cedenti === 1 ? "1 fornitore non è in rubrica" : "{n} fornitori non sono in rubrica", n: cedenti } } : {}),
    },
    {
      chiave: "fatture_senza_identificativo",
      numero: d.fatture_senza_identificativo,
      testo:
        d.fatture_senza_identificativo === 1
          ? "fattura senza P.IVA né codice fiscale del fornitore: va scelto a mano"
          : "fatture senza P.IVA né codice fiscale del fornitore: va scelto a mano",
    },
  ];
  return voci.filter((v) => v.numero > 0 || v.chiave === aperta);
}

const NIENTE: DaFare = { proposte: 0, da_ricontrollare: 0, fornitori_senza_tipo: 0, fatture_senza_fornitore: 0, fatture_senza_identificativo: 0 };
const AZIONE = "inline-flex items-center gap-1 text-left font-medium text-primary hover:underline";

export function DaFareAcquisti({ companyId, puoModificare = true, children }: { companyId: string; puoModificare?: boolean; children?: ReactNode }) {
  const t = useT();
  const permessi = usePermissions();
  const qc = useQueryClient();
  const [aperta, setAperta] = useState<Voce["chiave"] | null>(null);
  const { data, isLoading, isError } = useDaFareAcquisti(companyId);
  const banca = useUltimoEsitoTesoreria(companyId);
  const bollette = useUltimoEsitoBollette(companyId);
  const cedenti = useUltimoEsitoFornitoriDalleFatture(companyId);
  // Se gli acquisti non si leggono, banca e bollette si mostrano lo stesso.
  const voci = data || isError ? vociDaFare(data ?? NIENTE, { movimenti: banca?.attesa, bollette: bollette?.attesa, cedenti: cedenti?.attesa }, aperta) : [];

  // Finché banca, bollette e fornitori stanno leggendo non si può dire «niente da fare».
  const inLettura = [banca, bollette, cedenti].includes(undefined);
  // Quello che non si è riuscito a leggere si dice per nome: senza, sembrava che non ci fosse niente da fare.
  const nonLetti = [isError && "acquisti e fatture", banca?.nonLetto && "movimenti di banca", bollette?.nonLetto && "bollette", cedenti?.nonLetto && "fornitori da aggiungere"]
    .filter((x): x is string => !!x);
  const riprova = (): void => void qc.refetchQueries({ type: "active", predicate: (q) => q.state.status === "error" && q.queryKey.includes(companyId) });
  const segui = (chiave: Voce["chiave"]) => (v: boolean): void => setAperta(v ? chiave : null);

  const vai = (to: string, etichetta: string) => (
    <Link to={to} className={AZIONE}>{t(etichetta)}<ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden /></Link>
  );
  const apre = (etichetta: string) => (
    <button type="button" className={AZIONE}>{t(etichetta)}<ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden /></button>
  );
  /** Chi non può aprire la pagina non trova un link che lo respinge. */
  const azione = (chiave: Voce["chiave"]): ReactNode => {
    switch (chiave) {
      case "proposte":
        return <VerificaCollegamentiDialog companyId={companyId} puoModificare={puoModificare} filtro="proposte" trigger={apre("Conferma i collegamenti")} onAperto={segui(chiave)} />;
      case "da_ricontrollare":
        return <VerificaCollegamentiDialog companyId={companyId} puoModificare={puoModificare} filtro="da_ricontrollare" trigger={apre("Ricontrolla")} onAperto={segui(chiave)} />;
      case "movimenti":
        return permessi.canViewTesoreria && vai("/azienda/tesoreria", "Tesoreria");
      case "bollette":
        return permessi.canViewCosts && vai("/azienda/costi?tab=utenze", "Utenze");
      case "fornitori_senza_tipo":
        return permessi.canViewBilling && vai("/azienda/documenti/tipi-fornitori", "Tipi dei fornitori");
      case "fatture_con_identificativo":
        return permessi.canViewSettingsSuppliers && vai("/azienda/impostazioni/fornitori", "Fornitori");
      case "fatture_senza_identificativo":
        return permessi.canViewBilling && <AbbinaPerFornitoreDialog companyId={companyId} trigger={apre("Abbina per fornitore")} onAperto={segui(chiave)} />;
    }
  };

  return (
    <section className="space-y-2" aria-labelledby="da-fare-acquisti">
      <h2 id="da-fare-acquisti" className="font-medium">{t("Da fare")}</h2>
      {isLoading && <p className="text-sm text-muted-foreground">{t("Carico…")}</p>}
      {nonLetti.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          {t("Non riesco a leggere: {cosa}.", { cosa: nonLetti.map((x) => t(x)).join(", ") })}{" "}
          <button type="button" className="underline" onClick={riprova}>{t("Riprova")}</button>
        </p>
      )}
      {data && !voci.length && !inLettura && !nonLetti.length && <p className="text-sm text-muted-foreground">{t("Niente da fare: le regole hanno chiuso tutto.")}</p>}
      {voci.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card">
          {voci.map((v) => (
            <li key={v.chiave} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-1 px-4 py-2 text-sm md:grid-cols-[3rem_minmax(0,1fr)_14rem] md:items-center">
              <span className="font-semibold tabular-nums">{new Intl.NumberFormat(intlCampo()).format(v.numero)}</span>
              <span>
                {t(v.testo)}
                {v.nota && <span className="block text-xs text-muted-foreground">{t(v.nota.testo, { n: v.nota.n })}</span>}
              </span>
              <span className="col-start-2 md:col-start-auto">{azione(v.chiave)}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

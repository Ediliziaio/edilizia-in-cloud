/**
 * useRendicontoAppaltoPDF — stampa il rendiconto da mandare al committente.
 *
 *   const { stampa, isGenerating } = useRendicontoAppaltoPDF();
 *   await stampa(salId);   // scarica Rendiconto-{numero}.pdf
 *
 * Legge il documento, le sue righe congelate, i cantieri a cui appartengono,
 * il contratto e le due anagrafiche; raggruppa per cantiere e genera il PDF.
 *
 * Le righe NON si rileggono dalle tariffe: si leggono dal rendiconto, dove sono
 * state congelate. È il senso del congelamento — la carta che il committente ha
 * in mano deve restare quella anche se domani il listino cambia.
 *
 * `@react-pdf/renderer` e il template arrivano con un import dinamico al primo
 * click, come in useShipmentDDTPDF: sono il pezzo pesante del bundle.
 *
 * Fase 5 del Modulo Appaltatori (28/10/2026).
 *
 * Dall'08/12/2026 legge anche il modello PDF `rendiconto_appalto` dell'azienda (Modelli PDF) e lo
 * passa al documento: senza modello salvato il PDF resta identico a quello di prima.
 */
import { useCallback, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { raggruppaPerCantiere, type RigaDaStampare } from "@/lib/appalto/fattura";
import { STATI_SAL } from "@/lib/appalto/rendiconto";
import { giornaleDaAllegare, type RigaGiornaleDb } from "@/lib/appalto/giornaleAllegato";
import { caricaDatiSocietari, righeSocietarie } from "../../supabase/functions/_shared/datiSocietari";
import { leggiModelloPdf } from "@/lib/modelliPdf/repository";
import { modelloPdfStandard, type ModelloPdf } from "@/lib/modelliPdf/catalogo";

let pdfModulePromise: Promise<{
  pdf: typeof import("@react-pdf/renderer").pdf;
  RendicontoAppaltoPDF: typeof import("@/components/orders/RendicontoAppaltoPDF").RendicontoAppaltoPDF;
}> | null = null;

function loadPdfModule() {
  if (!pdfModulePromise) {
    pdfModulePromise = Promise.all([
      import("@react-pdf/renderer"),
      import("@/components/orders/RendicontoAppaltoPDF"),
    ]).then(([pdfMod, tplMod]) => ({
      pdf: pdfMod.pdf,
      RendicontoAppaltoPDF: tplMod.RendicontoAppaltoPDF,
    })).catch((error: unknown) => {
      pdfModulePromise = null;
      throw new Error("Impossibile caricare il generatore del rendiconto. Riprova o ricarica la pagina.", { cause: error });
    });
  }
  return pdfModulePromise;
}

interface SalRecord {
  id: string;
  numero: number;
  stato: string;
  periodo_dal: string;
  periodo_al: string;
  totale: number;
  ritenuta_pct: number;
  ritenuta: number;
  netto: number;
  note: string | null;
  company_id: string;
  committente_id: string;
  contratto_id: string | null;
}

const nomeDi = (p: { business_name?: string | null; first_name?: string | null; last_name?: string | null }) =>
  p.business_name?.trim() || [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "Committente";

export function useRendicontoAppaltoPDF() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const companyName = effectiveCompany?.name;
  const [isGenerating, setIsGenerating] = useState(false);
  // setState non è sincrono: due click ravvicinati vedrebbero entrambi false.
  const inCorso = useRef(false);

  const stampa = useCallback(
    /** Con `soloFile` restituisce il PDF senza scaricarlo (per mandarlo in firma). */
    async (salId: string, opzioni?: { soloFile?: boolean }): Promise<Blob | null> => {
      if (!companyId) {
        toast.error("Nessuna azienda attiva");
        return null;
      }
      if (inCorso.current) return null;
      inCorso.current = true;
      setIsGenerating(true);
      try {
        const { data: salRaw, error: salErr } = await (supabase as any)
          .from("appalto_sal")
          .select(
            "id, numero, stato, periodo_dal, periodo_al, totale, ritenuta_pct, ritenuta, netto, note, company_id, committente_id, contratto_id",
          )
          .eq("id", salId)
          .eq("company_id", companyId)
          .maybeSingle();
        if (salErr) throw salErr;
        if (!salRaw) throw new Error("Rendiconto non trovato");
        const sal = salRaw as SalRecord;

        const { data: righeRaw, error: righeErr } = await (supabase as any)
          .from("appalto_rendiconto_righe")
          .select(
            "id, order_id, data, descrizione, unita_misura, prezzo_unitario, quantita, maggiorazione_pct, importo, extra_contratto, note",
          )
          .eq("sal_id", salId)
          .order("data", { ascending: true });
        if (righeErr) throw righeErr;
        const righe = (righeRaw ?? []) as RigaDaStampare[];
        if (righe.length === 0) {
          throw new Error("Questo rendiconto non ha righe: non c'è niente da stampare");
        }

        const orderIds = [...new Set(righe.map((r) => r.order_id))];
        const [cantieriRes, committenteRes, contrattoRes, societari, logoRes, logoAnagrafica] = await Promise.all([
          supabase.from("orders").select("id, order_code, description").in("id", orderIds),
          supabase
            .from("profiles")
            .select("business_name, first_name, last_name, vat_number, fiscal_code, address, city, postal_code, province")
            .eq("id", sal.committente_id)
            .maybeSingle(),
          // Senza contratto (commessa non in appalto) non c'è niente da leggere:
          // la testata del PDF resta col solo nome del committente.
          sal.contratto_id
            ? (supabase as any)
                .from("appalto_contratti")
                .select("nome, riferimento_committente")
                .eq("id", sal.contratto_id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          // `companies` non ha address/city: la lettura falliva e in testata restava il solo nome (09/11/2026).
          caricaDatiSocietari(supabase, companyId),
          // Il logo in testata (10/11/2026): il rendiconto usciva senza, e senza nome dell'impresa.
          // Col colore principale: l'accento dello stile unico dei documenti (10/11/2026).
          supabase.from("companies").select("logo_url, brand_primary_color").eq("id", companyId).maybeSingle(),
          // Come gli altri documenti (15/11/2026): prima il logo dell'anagrafica, poi quello dell'azienda.
          supabase.from("anagrafica_azienda").select("logo_url").eq("company_id", companyId).maybeSingle(),
        ]);

        // Il modello dei Modelli PDF; se la lettura non riesce il rendiconto esce con lo standard,
        // che è esattamente l'uscita di prima del lotto 2.
        const modello: ModelloPdf = await leggiModelloPdf(companyId, "rendiconto_appalto")
          .catch(() => modelloPdfStandard("rendiconto_appalto"));

        const cantieri = raggruppaPerCantiere(righe, (cantieriRes.data ?? []) as Array<{
          id: string;
          order_code: string | null;
          description: string | null;
        }>);

        const comm = (committenteRes.data ?? {}) as Record<string, string | null>;
        const contratto = (contrattoRes.data ?? {}) as { nome?: string | null; riferimento_committente?: string | null };

        // Il giornale è un allegato: se chi stampa non può leggerlo, il rendiconto esce lo stesso.
        const { data: pagineGiornale } = await (supabase as any)
          .from("giornale_lavori")
          .select("order_id, data_lavori, condizioni_meteo, lavorazioni_eseguite, materiali_utilizzati, personale_presente, firmato_da, pm_signed_at")
          .in("order_id", orderIds)
          .eq("stato", "firmata")
          .gte("data_lavori", sal.periodo_dal)
          .lte("data_lavori", sal.periodo_al);
        const nomiCantieri = new Map(((cantieriRes.data ?? []) as Array<{ id: string; order_code: string | null; description: string | null }>)
          .map((o) => [o.id, [o.order_code, o.description].filter(Boolean).join(" · ") || "Cantiere"]));
        const giornale = giornaleDaAllegare(righe as unknown as Array<{ order_id: string; data: string }>, (pagineGiornale ?? []) as RigaGiornaleDb[], nomiCantieri);

        const { pdf, RendicontoAppaltoPDF } = await loadPdfModule();
        const blob = await pdf(
          RendicontoAppaltoPDF({
            numero: sal.numero,
            periodoDal: sal.periodo_dal,
            periodoAl: sal.periodo_al,
            statoEtichetta: STATI_SAL[sal.stato]?.etichetta ?? sal.stato,
            azienda: {
              name: societari?.ragioneSociale || companyName || "—",
              logo_url: (logoAnagrafica.data as { logo_url?: string | null } | null)?.logo_url
                || (logoRes.data as { logo_url?: string | null } | null)?.logo_url || null,
              colore: (logoRes.data as { brand_primary_color?: string | null } | null)?.brand_primary_color ?? null,
            },
            societarie: righeSocietarie(societari),
            companyId: companyId,
            committente: {
              ragione_sociale: nomeDi(comm),
              vat_number: comm.vat_number,
              fiscal_code: comm.fiscal_code,
              address: comm.address,
              city: comm.city,
              postal_code: comm.postal_code,
              province: comm.province,
            },
            contrattoNome: contratto.nome ?? null,
            riferimentoCommittente: contratto.riferimento_committente ?? null,
            cantieri,
            totale: Number(sal.totale),
            ritenutaPct: Number(sal.ritenuta_pct),
            ritenuta: Number(sal.ritenuta),
            netto: Number(sal.netto),
            note: sal.note,
            giornale,
            modello,
          }),
        ).toBlob();
        if (opzioni?.soloFile) return blob;

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Rendiconto-${sal.numero}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return blob;
      } catch (e) {
        logger.error("useRendicontoAppaltoPDF", e);
        toast.error("Rendiconto non stampato", {
          description: e instanceof Error ? e.message : "Riprova",
        });
        return null;
      } finally {
        inCorso.current = false;
        setIsGenerating(false);
      }
    },
    [companyId, companyName],
  );

  return { stampa, isGenerating };
}

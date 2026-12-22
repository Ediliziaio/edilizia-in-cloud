/**
 * I dati del rendiconto d'appalto (SAL) pronti da stampare: documento, righe congelate, cantieri, contratto, anagrafiche
 * e giornale allegato. Li usano la stampa (`useRendicontoAppaltoPDF`) e l'anteprima dei Modelli PDF (22/12/2026).
 * Il modello dell'azienda NON è qui dentro: lo aggiunge chi stampa.
 */
import { supabase } from "@/integrations/supabase/client";
import { raggruppaPerCantiere } from "@/lib/appalto/fattura";
import { leggiCantieriSal, leggiRigheSal } from "@/lib/appalto/righeSal";
import { STATI_SAL } from "@/lib/appalto/rendiconto";
import { giornaleDaAllegare, type RigaGiornaleDb } from "@/lib/appalto/giornaleAllegato";
import type { RendicontoAppaltoPDFProps } from "@/components/orders/RendicontoAppaltoPDF";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";

/* eslint-disable @typescript-eslint/no-explicit-any -- appalto_* non sono nei tipi generati, come nel resto del modulo */
interface SalRecord {
  id: string;
  numero: number;
  stato: string;
  periodo_dal: string;
  periodo_al: string;
  totale: number;
  righe_contate: number;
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

export async function datiRendicontoAppalto(companyId: string, companyName: string | undefined, salId: string): Promise<Omit<RendicontoAppaltoPDFProps, "modello">> {
  const { data: salRaw, error: salErr } = await (supabase as any)
    .from("appalto_sal")
    .select(
      "id, numero, stato, periodo_dal, periodo_al, righe_contate, totale, ritenuta_pct, ritenuta, netto, note, company_id, committente_id, contratto_id",
    )
    .eq("id", salId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (salErr) throw salErr;
  if (!salRaw) throw new Error("Rendiconto non trovato");
  const sal = salRaw as SalRecord;

  const righe = await leggiRigheSal(sal);

  const orderIds = [...new Set(righe.map((r) => r.order_id))];
  const [ordiniSal, committenteRes, contrattoRes, societari, logoRes, logoAnagrafica] = await Promise.all([
    leggiCantieriSal(orderIds),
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
    supabase.from("companies").select("logo_url, brand_primary_color, brand_secondary_color").eq("id", companyId).maybeSingle(),
    // Come gli altri documenti (15/11/2026): prima il logo dell'anagrafica, poi quello dell'azienda.
    supabase.from("anagrafica_azienda").select("logo_url").eq("company_id", companyId).maybeSingle(),
  ]);

  const cantieri = raggruppaPerCantiere(righe, ordiniSal);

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
  const nomiCantieri = new Map(ordiniSal
    .map((o) => [o.id, [o.order_code, o.description].filter(Boolean).join(" · ") || "Cantiere"]));
  const giornale = giornaleDaAllegare(righe as unknown as Array<{ order_id: string; data: string }>, (pagineGiornale ?? []) as RigaGiornaleDb[], nomiCantieri);

  return {
    numero: sal.numero,
    periodoDal: sal.periodo_dal,
    periodoAl: sal.periodo_al,
    statoEtichetta: STATI_SAL[sal.stato]?.etichetta ?? sal.stato,
    azienda: {
      name: societari?.ragioneSociale || companyName || "—",
      logo_url: (logoAnagrafica.data as { logo_url?: string | null } | null)?.logo_url
        || (logoRes.data as { logo_url?: string | null } | null)?.logo_url || null,
      colore: (logoRes.data as { brand_primary_color?: string | null } | null)?.brand_primary_color ?? null,
      coloreSecondario: (logoRes.data as { brand_secondary_color?: string | null } | null)?.brand_secondary_color ?? null,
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
  };
}

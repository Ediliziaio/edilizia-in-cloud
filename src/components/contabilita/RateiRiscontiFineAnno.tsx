import { TabellaContabile } from "./TabellaContabile";
/**
 * Ratei e risconti al 31/12 nella contabilità generale (11/11/2026, docs/piano-assestamenti-fine-anno.md, lotto 2).
 *
 * Un elenco per esercizio: costo o ricavo, importo, periodo. La quota da spostare la calcola il
 * database a giorni (contabilita_quota_rateo_risconto); «Registra» scrive la scrittura al 31/12 e il
 * suo storno all'01/01 dell'anno dopo (contabilita_ratei_risconti_registra). Se l'elenco cambia, le
 * due scritture si stornano e si rifanno.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { leggiImportoItaliano } from "@/lib/orders/salCertificato";
import { ContiPerRuolo, useContiMovimentabili, type RuoloConto } from "./ContiPerRuolo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { MessaggioPerUtente, righeToccate } from "@/lib/impostazioni/erroriPerUtente";

const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
const dataIt = (d: string) => d.split("-").reverse().join("/");

export type TipoRateoRisconto = "risconto_attivo" | "risconto_passivo" | "rateo_attivo" | "rateo_passivo" | "fattura_da_ricevere" | "fattura_da_emettere";

/** Ogni tipo: cosa vuol dire in parole, su che natura di conto si appoggia, e il conto di stato patrimoniale. */
export const TIPI_RATEI_RISCONTI: Record<TipoRateoRisconto, { nome: string; spiegazione: string; natura: "costo" | "ricavo"; ruolo: RuoloConto }> = {
  risconto_attivo: {
    nome: "Risconto attivo", natura: "costo",
    spiegazione: "Un costo già registrato che vale anche per l'anno dopo (assicurazione, canone anticipato).",
    ruolo: { ruolo: "07.02", etichetta: "Risconti attivi (stato patrimoniale)", natura: "attivo" },
  },
  risconto_passivo: {
    nome: "Risconto passivo", natura: "ricavo",
    spiegazione: "Un ricavo già fatturato che vale anche per l'anno dopo.",
    ruolo: { ruolo: "14.02", etichetta: "Risconti passivi (stato patrimoniale)", natura: "passivo" },
  },
  rateo_attivo: {
    nome: "Rateo attivo", natura: "ricavo",
    spiegazione: "Un ricavo maturato quest'anno che si fatturerà l'anno dopo (interessi, affitti posticipati).",
    ruolo: { ruolo: "07.01", etichetta: "Ratei attivi (stato patrimoniale)", natura: "attivo" },
  },
  rateo_passivo: {
    nome: "Rateo passivo", natura: "costo",
    spiegazione: "Un costo maturato quest'anno che arriverà in fattura l'anno dopo (utenze, noleggi).",
    ruolo: { ruolo: "14.01", etichetta: "Ratei passivi (stato patrimoniale)", natura: "passivo" },
  },
  fattura_da_ricevere: {
    nome: "Fattura da ricevere", natura: "costo",
    spiegazione: "Un costo di quest'anno la cui fattura arriverà l'anno dopo (lavori finiti a dicembre, utenze): va tutto nell'anno.",
    ruolo: { ruolo: "13.05", etichetta: "Fatture da ricevere (stato patrimoniale)", natura: "passivo" },
  },
  fattura_da_emettere: {
    nome: "Fattura da emettere", natura: "ricavo",
    spiegazione: "Un ricavo maturato quest'anno che si fatturerà l'anno dopo (un SAL di dicembre): va tutto nell'anno.",
    ruolo: { ruolo: "05.02", etichetta: "Fatture da emettere (stato patrimoniale)", natura: "attivo" },
  },
};
const TIPI = Object.keys(TIPI_RATEI_RISCONTI) as TipoRateoRisconto[];

export interface VoceRateoRisconto {
  id: string; tipo: TipoRateoRisconto; descrizione: string; conto: string; importo: number; dal: string; al: string; quota: number;
  /** L'anno in cui è stata inserita: un risconto pluriennale torna da solo finché il suo periodo non finisce. */
  esercizio: number | null; da_anni_prima: boolean;
}
export interface EsitoRateiRisconti {
  voci: VoceRateoRisconto[]; totale: number; registrata: boolean; da_aggiornare: boolean; conti_mancanti: string[];
  /** Voci di anni prima ancora in corso che aspettano la registrazione dell'anno prima. */
  da_anni_prima_sospese: number;
}

/** La risposta della funzione, letta in modo sicuro. */
export function leggiEsitoRateiRisconti(j: Json): EsitoRateiRisconti {
  const o = (j ?? {}) as Record<string, unknown>;
  const voci = Array.isArray(o.voci) ? o.voci : [];
  return {
    voci: voci.map((x) => {
      const v = (x ?? {}) as Record<string, unknown>;
      const tipo = TIPI.includes(v.tipo as TipoRateoRisconto) ? (v.tipo as TipoRateoRisconto) : "risconto_attivo";
      return {
        id: String(v.id ?? ""), tipo, descrizione: String(v.descrizione ?? ""), conto: String(v.conto ?? ""),
        importo: Number(v.importo) || 0, dal: String(v.dal ?? ""), al: String(v.al ?? ""), quota: Number(v.quota) || 0,
        esercizio: Number(v.esercizio) || null, da_anni_prima: v.da_anni_prima === true,
      };
    }),
    totale: Number(o.totale) || 0,
    registrata: o.registrata === true,
    da_aggiornare: o.da_aggiornare === true,
    conti_mancanti: Array.isArray(o.conti_mancanti) ? o.conti_mancanti.map(String) : [],
    da_anni_prima_sospese: Number(o.da_anni_prima_sospese) || 0,
  };
}

interface Bozza { tipo: TipoRateoRisconto; descrizione: string; conto: string; importo: string; dal: string; al: string }

export function RateiRiscontiFineAnno({ companyId, anno, chiuso }: { companyId: string; anno: number; chiuso: boolean }) {
  const tTesto = useT();
  const qc = useQueryClient();
  const chiave = ["contabilita-generale", companyId, "ratei-risconti", anno];
  const vuota: Bozza = { tipo: "risconto_attivo", descrizione: "", conto: "", importo: "", dal: "", al: "" };
  const [bozza, setBozza] = useState<Bozza>(vuota);
  const conti = useContiMovimentabili(companyId);

  const elenco = useQuery({
    queryKey: chiave,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("contabilita_ratei_risconti_registra", { p_company: companyId, p_anno: anno, p_anteprima: true });
      if (error) throw error;
      return leggiEsitoRateiRisconti(data);
    },
  });
  const aggiorna = () => { void qc.invalidateQueries({ queryKey: ["contabilita-generale", companyId] }); };
  const errore = (titolo: string) => (e: unknown) => toast.error(titolo, { description: messaggioErrore(e) });

  const importo = leggiImportoItaliano(bozza.importo);
  const bozzaValida = bozza.descrizione.trim() !== "" && bozza.conto !== "" && Number.isFinite(importo) && importo > 0
    && bozza.dal !== "" && bozza.al !== "" && bozza.al >= bozza.dal;

  const aggiungi = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("contabilita_ratei_risconti").insert({
        company_id: companyId, esercizio: anno, tipo: bozza.tipo, descrizione: bozza.descrizione.trim(),
        conto_id: bozza.conto, importo, dal: bozza.dal, al: bozza.al,
      });
      if (error) throw error;
    },
    onSuccess: () => { setBozza({ ...vuota, tipo: bozza.tipo }); aggiorna(); },
    onError: errore(tTesto("Voce non aggiunta")),
  });
  const togli = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("contabilita_ratei_risconti").delete().eq("id", id).eq("company_id", companyId).select("id");
      if (error) throw error;
      if (righeToccate(data) === 0) throw new MessaggioPerUtente(tTesto("Salvataggio non riuscito: controlla i permessi o riprova."));
    },
    onSuccess: aggiorna,
    onError: errore(tTesto("Voce non tolta")),
  });
  const registra = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("contabilita_ratei_risconti_registra", { p_company: companyId, p_anno: anno, p_anteprima: false });
      if (error) throw error;
      return leggiEsitoRateiRisconti(data);
    },
    onSuccess: (r) => {
      toast.success(r.registrata ? tTesto("Ratei e risconti registrati al 31/12/{anno}, stornati all'01/01/{anno2}", { anno, anno2: anno + 1 }) : tTesto("Nessun rateo o risconto da registrare"));
      aggiorna();
    },
    onError: errore(tTesto("Ratei e risconti non registrati")),
  });

  if (elenco.isLoading) return <p role="status" className="text-sm text-muted-foreground">{tTesto("Carico ratei e risconti…")}</p>;
  if (elenco.isError || !elenco.data) return <p role="alert" className="text-sm text-destructive">{tTesto("Ratei e risconti non disponibili.")} <Button variant="link" className="h-auto p-0" onClick={() => void elenco.refetch()}>{tTesto("Riprova")}</Button></p>;
  const e = elenco.data;
  const mancanti = TIPI.map((t) => TIPI_RATEI_RISCONTI[t].ruolo).filter((r) => e.conti_mancanti.includes(r.ruolo));
  const tipo = TIPI_RATEI_RISCONTI[bozza.tipo];

  return (
    <div className="space-y-3">
      <ContiPerRuolo companyId={companyId} ruoli={mancanti} chiuso={chiuso} />
      <TabellaContabile>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-2">{tTesto("Voce")}</th><th className="p-2">{tTesto("Conto")}</th><th className="p-2">{tTesto("Periodo")}</th><th className="p-2 text-right">{tTesto("Importo")}</th><th className="p-2 text-right">{tTesto("Quota al 31/12")}</th><th className="p-2" /></tr>
          </thead>
          <tbody>
            {e.voci.length === 0 ? (
              <tr><td colSpan={6} className="p-4 text-center text-muted-foreground">{tTesto("Nessun rateo o risconto per il {anno}.", { anno })}</td></tr>
            ) : e.voci.map((v) => (
              <tr key={v.id} className="border-t">
                <td className="p-2">{v.descrizione}<p className="text-xs text-muted-foreground">{tTesto(TIPI_RATEI_RISCONTI[v.tipo].nome)}{v.da_anni_prima && v.esercizio ? ` · ${tTesto("inserita nel {anno}, ancora in corso", { anno: v.esercizio })}` : ""}</p></td>
                <td className="p-2 text-xs">{v.conto}</td>
                <td className="p-2 whitespace-nowrap text-xs">{dataIt(v.dal)} – {dataIt(v.al)}</td>
                <td className="p-2 text-right tabular-nums text-muted-foreground">{euro(v.importo)}</td>
                <td className="p-2 text-right font-medium tabular-nums">{euro(v.quota)}</td>
                <td className="p-2 text-right">
                  {/* Quella di un anno prima si toglie dal suo anno: qui è la stessa riga, e toglierla cambierebbe anche quello. */}
                  {v.da_anni_prima ? null : <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={tTesto("Togli {descrizione}", { descrizione: String(v.descrizione ?? "") })} disabled={chiuso || togli.isPending}
                    onClick={() => togli.mutate(v.id)}><Trash2 className="h-4 w-4" /></Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TabellaContabile>

      {e.da_anni_prima_sospese > 0 && (
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-100">
          {tTesto("{n} voci del {prima} coprono anche il {anno}: entrano qui dopo aver registrato i ratei e risconti del {prima}.", { n: e.da_anni_prima_sospese, prima: anno - 1, anno })}
        </p>
      )}
      {!chiuso && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-6">
            <Select value={bozza.tipo} onValueChange={(t) => setBozza({ ...bozza, tipo: t as TipoRateoRisconto, conto: "" })}>
              <SelectTrigger aria-label={tTesto("Tipo")} className="h-8 text-xs sm:col-span-2"><SelectValue /></SelectTrigger>
              <SelectContent>{TIPI.map((t) => <SelectItem key={t} value={t} className="text-xs">{tTesto(TIPI_RATEI_RISCONTI[t].nome)}</SelectItem>)}</SelectContent>
            </Select>
            <Input aria-label={tTesto("Descrizione")} placeholder={tTesto("Descrizione")} className="h-8 text-xs sm:col-span-4"
              value={bozza.descrizione} onChange={(ev) => setBozza({ ...bozza, descrizione: ev.target.value })} />
            <Select value={bozza.conto} onValueChange={(c) => setBozza({ ...bozza, conto: c })}>
              <SelectTrigger aria-label={tipo.natura === "costo" ? tTesto("Conto di costo") : tTesto("Conto di ricavo")} className="h-8 text-xs sm:col-span-3"><SelectValue placeholder={tipo.natura === "costo" ? tTesto("Conto di costo…") : tTesto("Conto di ricavo…")} /></SelectTrigger>
              <SelectContent>
                {(conti.data ?? []).filter((c) => c.natura === tipo.natura).map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">{c.codice} {c.descrizione}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input aria-label={tTesto("Importo")} placeholder={tTesto("Importo intero")} inputMode="decimal" className="h-8 text-right text-xs tabular-nums"
              value={bozza.importo} onChange={(ev) => setBozza({ ...bozza, importo: ev.target.value })} />
            <Input aria-label={tTesto("Dal")} type="date" className="h-8 text-xs" value={bozza.dal} onChange={(ev) => setBozza({ ...bozza, dal: ev.target.value })} />
            <Input aria-label={tTesto("Al")} type="date" className="h-8 text-xs" value={bozza.al} onChange={(ev) => setBozza({ ...bozza, al: ev.target.value })} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{tTesto(tipo.spiegazione)} {tipo.nome.startsWith("Fattura") ? tTesto("L'importo va tutto al 31/12 e si riapre all'01/01, quando arriva la fattura.") : tTesto("Scrivi l'importo intero del periodo: la quota la calcolo a giorni.")}</p>
            <Button size="sm" variant="secondary" disabled={!bozzaValida || aggiungi.isPending} onClick={() => aggiungi.mutate()}>{tTesto("Aggiungi")}</Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {e.da_aggiornare ? <strong className="text-orange-700">{tTesto("Da aggiornare: l'elenco è cambiato dopo la registrazione. Premi «Registra».")}</strong>
            : e.registrata ? tTesto("Registrati: se cambi l'elenco, le scritture si stornano e si rifanno.") : tTesto("Non ancora registrati.")}
          {" "}{tTesto("Al 31/12 la quota passa sul conto di rateo o risconto; all'01/01/{anno} torna indietro da sola.", { anno: anno + 1 })}
        </p>
        <Button size="sm" variant="outline" disabled={chiuso || mancanti.length > 0 || registra.isPending || (e.voci.length === 0 && !e.registrata)}
          onClick={() => registra.mutate()}>
          {registra.isPending ? tTesto("Registrazione…") : tTesto("Registra ratei e risconti")}
        </Button>
      </div>
    </div>
  );
}

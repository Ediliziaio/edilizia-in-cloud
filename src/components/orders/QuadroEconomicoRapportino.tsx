import { ModificaVoceRapportino } from "./ModificaVoceRapportino";
import { misuraRapportino } from "@/lib/campo/correzioneRapportino";
import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * I soldi del rapportino: per persona ore, costo orario e costo; per i mezzi ore × costo orario; le voci
 * aggiunte dall'ufficio col prezzo del listino. Il permesso lo controlla il database.
 *
 * 14/11/2026 (piano rapportini/listini, Fasi 2 e 3):
 * - «Aggiungi voce» cerca nel listino generale (codice, descrizione, categoria, unità) e propone il prezzo
 *   della regola: eccezione di cantiere, listino del committente, listino generale, altrimenti «da definire».
 *   Il rapportino salva prezzo, provenienza e modifica a mano: cambiare il listino dopo non lo tocca.
 * - Un costo orario mancante (operaio o mezzo) non vale 0 €: «costo da completare», margine incompleto.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { useAuth } from "@/contexts/AuthContext";
import { useCatalogoVociRapportino } from "@/hooks/useCatalogoVociRapportino";
import { formatCurrency } from "@/lib/formatters";
import { avvisoUnita, CercaNelListino, COLORE_FONTE } from "@/components/orders/CercaNelListino";
import { DocumentiRapportino } from "@/components/orders/DocumentiRapportino";
import { CampiViaggioRapportino } from "./CampiViaggioRapportino";
import { dettagliViaggio, leggiDettagliViaggio, misureViaggioValide, unitaChilometro, voceTrasporto, type BozzaViaggio } from "@/lib/campo/viaggiRapportino";
import {
  etichettaPrezzo, prezzoModificatoAMano, totaliQuadro,
  type FontePrezzo, type MancanzaCosto, type VoceListino,
} from "@/lib/campo/prezzoVoceRapportino";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/** Da dove viene il costo orario del mezzo: scritto a mano sulla scheda o stimato dalle fatture (27/11/2026). */
function FonteCostoMezzo({ mezzoId, haCosto }: { mezzoId: string; haCosto: boolean }) {
  const t = useT();
  const { data } = useQuery({
    queryKey: ["mezzo-costo-orario", mezzoId],
    enabled: haCosto,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: d, error } = await (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ data: { manuale?: number | null } | null; error: unknown }> })
        .rpc("mezzo_costo_orario_leggi", { p_mezzo: mezzoId });
      if (error) throw error;
      return d;
    },
  });
  if (!haCosto || !data) return <>{t("quota interna")}</>;
  return <>{data.manuale != null ? `${t("quota interna")} · ${t("scritto a mano")}` : `${t("quota interna")} · ${t("stimato dalle fatture")}`}</>;
}

interface Riga {
  emp: string | null; nome: string; ditta: boolean; ore: number; costo_orario: number | null; costo: number | null;
  unita: string | null; quantita: number | null; prezzo: number | null; ricavo: number | null; prezzo_fonte?: FontePrezzo | null;
  /** Ditta: il suo id e la voce del listino con cui si vendono le sue ore (14/11/2026). */
  sub?: string | null; voce_ditta?: string | null;
}
/** Come la commessa vende le ore: voce di manodopera del listino, contratto per qualifica, o non a parte. */
type OreInEconomia = { modo: "voce"; tariffa_id: string; codice: string | null; descrizione: string; unita: string } | { modo: "contratto" } | { modo: "no" };
interface Voce {
  id: string; descrizione: string; quantita: number; unita: string; costo_unitario: number | null; vendita_unitaria: number | null;
  codice?: string | null; prezzo_fonte?: FontePrezzo | null; vendita_proposta?: number | null; prezzo_a_mano?: boolean | null;
  viaggio?: unknown;
}
interface Mezzo {
  mezzo_id: string; nome: string | null; noleggio: boolean; ore: number; ore_stimate: boolean; costo_orario: number | null; importo: number | null;
  /** Il nolo del listino collegato al mezzo, e il prezzo che ne viene (14/11/2026). */
  voce_mezzo?: string | null; prezzo?: number | null; ricavo?: number | null; unita?: string | null; quantita?: number | null; prezzo_fonte?: FontePrezzo | null;
}

/** Collega un mezzo o una ditta alla sua voce del listino generale: per id, scelta da una persona. */
function CollegaVoce({ tipo, id, orderId, onFatto }: { tipo: "mezzo" | "ditta"; id: string; orderId: string; onFatto: () => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const collega = useMutation({
    mutationFn: async (tariffaId: string) => {
      const { error } = await rpc("voce_listino_imposta", { p_tipo: tipo, p_id: id, p_tariffa_id: tariffaId });
      if (error) throw error;
    },
    onSuccess: () => { setAperto(false); onFatto(); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Collegamento non salvato")),
  });
  if (!aperto) {
    return (
      <button type="button" className="tap-compact text-xs text-blue-700 underline" onClick={() => setAperto(true)}>
        {tipo === "mezzo" ? t("Collega il mezzo al suo nolo del listino") : t("Collega la ditta alla sua voce del listino")}
      </button>
    );
  }
  return (
    <div className="col-span-2 space-y-1">
      <CercaNelListino dove={{ orderId, data: null }} segnaposto={tipo === "mezzo" ? t("Nolo del listino (es. escavatore 40 qli)") : t("Voce delle ore della ditta")}
        conProdotti={false} onScegli={(v) => { if (v.tariffa_id) collega.mutate(v.tariffa_id); }} />
      <p className="text-[11px] text-muted-foreground">{t("Vale per i rapportini che non hanno già un prezzo fissato all’approvazione.")} <button type="button" className="underline" onClick={() => setAperto(false)}>{t("Annulla")}</button></p>
    </div>
  );
}
interface Quadro {
  personale_aggregato?: { costo: number | null }; persone: Riga[]; voci?: Voce[]; mezzi?: Mezzo[];
  costo_da_completare?: MancanzaCosto[]; ore_in_economia?: OreInEconomia; order_id?: string;
  appalto: boolean; a_corpo: boolean; registrato: boolean;
}

const ore = (n: number) => `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`;
const euro = (n: number | null | undefined) => (n == null ? "—" : formatCurrency(Number(n)));
const UNITA: Record<string, string> = { ora: "/h", h: "/h", giornata: "/giorno", uomo_giorno: "/giorno" };
const DOVE_PREZZO: Record<FontePrezzo, string> = { cantiere: "eccezione di cantiere", committente: "listino committente", generale: "listino generale", mancante: "prezzo da definire" };


const numero = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const testoNumero = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
type Bozza = { descrizione: string; quantita: string; unita: string; costo: string; vendita: string; voce: VoceListino | null; viaggio?: BozzaViaggio };
const VUOTA: Bozza = { descrizione: "", quantita: "1", unita: "cad", costo: "", vendita: "", voce: null };

// Le funzioni nuove non sono ancora nei tipi generati.
const rpc = (supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: unknown; error: Error | null }> }).rpc.bind(supabase);

export function QuadroEconomicoRapportino({ rapportinoId, puoModificare = false }: { rapportinoId: string; puoModificare?: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const permissions = usePermissions();
  const authorization=useWorkReportAuthorization();
  // The office correction command is separate from adding/removing cost items.
  // Preserve the old query footprint when there is no relevant new rule.
  const correctionSource=useQuery({
    queryKey:["rapportino-correzione-fonte",rapportinoId],
    enabled:authorization.explicit("correct"),retry:false,staleTime:0,gcTime:0,refetchOnWindowFocus:false,
    queryFn:async()=>{
      const{data,error}=await supabase.from("campo_rapportini").select("user_id,updated_at,annullato_at").eq("id",rapportinoId).single();
      if(error)throw error;return data;
    },
  });
  const puoCorreggere=authorization.explicit("correct")
    ? !!correctionSource.data && !correctionSource.data.annullato_at && authorization.correct(correctionSource.data.user_id)
    : puoModificare && authorization.correct();
  const [nuova, setNuova] = useState<Bozza | null>(null);
  const chiave = ["rapportino-quadro-economico", rapportinoId];
  const db = supabase as unknown as { from: (t: string) => { insert: (r: object) => Promise<{ error: Error | null }>; delete: () => { eq: (c: string, v: string) => Promise<{ error: Error | null }> } } };
  const aggiorna = () => {
    void qc.invalidateQueries({ queryKey: chiave });
    void qc.invalidateQueries({ queryKey: ["appalto-rendiconto"] });
    void qc.invalidateQueries({ queryKey: ["commessa-costi-da-completare"] });
  };
  const aggiungi = useMutation({
    mutationFn: async (v: Bozza) => {
      if (misuraRapportino(v.quantita, "Quantità") <= 0) throw new Error(t("La quantità deve essere maggiore di zero."));
      // Dal listino: il prezzo proposto lo rifà il database; mandiamo solo quello scritto, se c'è.
      const { error } = await db.from("rapportino_voci_libere").insert({
        rapportino_id: rapportinoId, descrizione: v.descrizione.trim(), quantita: misuraRapportino(v.quantita, "Quantità"), unita: v.unita.trim() || "cad",
        costo_unitario: v.costo.trim() ? misuraRapportino(v.costo, "Costo unitario") : null, vendita_unitaria: v.vendita.trim() ? misuraRapportino(v.vendita, "Vendita unitaria") : null,
        ...(v.voce?.tariffa_id ? { tariffa_id: v.voce.tariffa_id } : {}),
        ...(v.viaggio || (voceTrasporto(v.descrizione, v.unita) && unitaChilometro(v.unita))
          ? { viaggio: dettagliViaggio(v.viaggio ?? {}, v.unita, v.quantita) } : {}),
      });
      if (error) throw error;
    },
    onSuccess: () => { setNuova(null); aggiorna(); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Voce non salvata")),
  });
  const togli = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("rapportino_voci_libere").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: aggiorna,
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Voce non tolta")),
  });
  const [scegliOre, setScegliOre] = useState(false);
  const impostaOre = useMutation({
    mutationFn: async ({ orderId, tariffaId }: { orderId: string; tariffaId: string | null }) => {
      const { error } = await rpc("commessa_imposta_ore_in_economia", { p_order_id: orderId, p_tariffa_id: tariffaId });
      if (error) throw error;
    },
    onSuccess: () => { setScegliOre(false); void qc.invalidateQueries({ queryKey: ["rapportino-quadro-economico"] }); },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("Impostazione non salvata")),
  });
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { data: catalogo } = useCatalogoVociRapportino(companyId, puoModificare);
  const vociPronte = Array.isArray(catalogo?.voci) ? catalogo!.voci : [];
  const aMano = catalogo?.aMano ?? true;
  const puoAggiungere = puoModificare;
  const vedeImporti = permissions.canViewOrderAmounts;
  const quadro = useQuery({
    queryKey: chiave,
    queryFn: async () => {
      const { data, error } = await rpc("rapportino_quadro_economico", { p_rapportino_id: rapportinoId });
      if (error) throw error;
      return data as Quadro | null;
    },
    retry: false,
  });
  const { data } = quadro;
  if (quadro.isError) return <p role="alert" className="rounded border p-3 text-sm">{t("Quadro economico non disponibile.")} <Button variant="outline" size="sm" onClick={() => void quadro.refetch()}>{t("Riprova")}</Button></p>;
  if (!data || !Array.isArray(data.persone) || (!data.persone.length && !data.voci?.length && !data.personale_aggregato && !puoModificare)) return null;

  const voci = (data.voci ?? []).map((voce) => ({ ...voce, viaggio: voce.viaggio ? leggiDettagliViaggio(voce.viaggio) : null }));
  const mezzi = Array.isArray(data.mezzi) ? data.mezzi : [];
  const mancanze = Array.isArray(data.costo_da_completare) ? data.costo_da_completare : [];
  const economia = data.ore_in_economia;
  const aggiornaQuadro = () => { void qc.invalidateQueries({ queryKey: ["rapportino-quadro-economico"] }); };
  const conVendita = vedeImporti && ((data.appalto && !data.a_corpo) || economia?.modo === "voce" || voci.some((v) => Number(v.vendita_unitaria ?? 0) > 0 || v.prezzo_fonte)
    || mezzi.some((m) => m.prezzo != null) || data.persone.some((p) => p.ditta && p.prezzo != null));
  const costoVoce = (v: Voce) => (v.costo_unitario == null ? null : Number(v.quantita) * Number(v.costo_unitario));
  const ricavoVoce = (v: Voce) => (v.vendita_unitaria == null ? null : Number(v.quantita) * Number(v.vendita_unitaria));
  const tot = totaliQuadro({
    persone: data.persone, mezzi, voci,
    personaleAggregato: data.personale_aggregato?.costo ?? null, costoDaCompletare: mancanze,
  });
  const totOre = data.persone.reduce((s, r) => s + Number(r.ore), 0);
  const margine = (r: Riga) => (r.ricavo == null || r.costo == null ? null : Number(r.ricavo) - Number(r.costo));

  const scegliDalListino = (v: VoceListino) => setNuova((n) => ({
    ...(n ?? VUOTA), voce: v, descrizione: v.descrizione, unita: v.unita,
    quantita: unitaChilometro(v.unita) ? "" : (n?.quantita || "1"),
    costo: testoNumero(v.costo_unitario), vendita: testoNumero(v.prezzo),
    viaggio: voceTrasporto(v.categoria ?? "", v.unita) ? {} : undefined,
  }));
  const datiViaggioValidi = !nuova ||
    ((!nuova.viaggio || misureViaggioValide(nuova.viaggio)) &&
      (!(nuova.viaggio || voceTrasporto(nuova.descrizione, nuova.unita)) || numero(nuova.quantita) > 0));
  const venditaScritta = nuova && nuova.vendita.trim() ? numero(nuova.vendita) : null;
  const aManoNuova = !!nuova?.voce && "prezzo" in nuova.voce && venditaScritta != null && prezzoModificatoAMano(venditaScritta, nuova.voce.prezzo ?? null);

  return (
    <section aria-label={t("Costi del rapportino")} className="rounded-lg border text-[13px]">
      <h3 className="border-b px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {data.registrato ? t("Costi registrati") : t("Costi stimati")}
      </h3>
      {mancanze.length > 0 && (
        <div role="status" className="flex gap-2 border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p><strong>{t("Costo da completare")}</strong>: {t("{elenco}. Il costo del giorno è parziale e il margine non si calcola.", { elenco: mancanze.map((m) => `${m.nome} (${m.motivo})`).join(", ") })}</p>
        </div>
      )}
      {vedeImporti && economia && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5 text-xs text-muted-foreground">
          <span>
            {economia.modo === "voce" ? <>{t("Ore vendute in economia:")} <strong className="font-medium text-slate-800">{economia.codice ? `${economia.codice} · ` : ""}{economia.descrizione}</strong></>
              : economia.modo === "contratto" ? t("Ore prezzate dal contratto del committente, per qualifica")
              : t("Le ore non si vendono a parte: il prezzo è quello del contratto o del preventivo")}
          </span>
          {puoModificare && data.order_id && !scegliOre && (
            <>
              <button type="button" className="tap-compact text-blue-700 underline" onClick={() => setScegliOre(true)}>
                {economia.modo === "voce" ? t("cambia") : t("Vendi le ore in economia")}
              </button>
              {economia.modo === "voce" && (
                <button type="button" className="tap-compact text-blue-700 underline" disabled={impostaOre.isPending}
                  onClick={() => impostaOre.mutate({ orderId: data.order_id!, tariffaId: null })}>{t("non venderle a parte")}</button>
              )}
            </>
          )}
          {puoModificare && data.order_id && scegliOre && (
            <div className="basis-full space-y-1">
              <CercaNelListino dove={{ orderId: data.order_id, data: null }} segnaposto={t("Voce di manodopera del listino (es. ore operaio)")}
                conProdotti={false} onScegli={(v) => { if (v.tariffa_id) impostaOre.mutate({ orderId: data.order_id!, tariffaId: v.tariffa_id }); }} />
              <p>{t("Vale per tutti i rapportini della commessa: il prezzo segue il listino del committente se ha la voce, altrimenti il generale.")} <button type="button" className="underline" onClick={() => setScegliOre(false)}>{t("Annulla")}</button></p>
            </div>
          )}
        </div>
      )}
      {data.personale_aggregato && <p className="flex justify-between border-b px-3 py-2"><span>{t("Personale interno · costo aggregato")}</span><strong>{euro(data.personale_aggregato.costo)}</strong></p>}
      {mezzi.length > 0 && <p className="border-b px-3 py-2 text-xs text-muted-foreground">{t("Costo interno: ore del rapportino × costo orario della scheda mezzo. Per i noleggi il costo effettivo arriva dalle fatture. Il nolo collegato al listino è invece il prezzo al cliente.")}</p>}
      <ul className="divide-y">
        {data.persone.map((r, i) => (
          <li key={`${r.emp ?? r.nome}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-1.5">
            <span className="min-w-0 truncate font-medium text-slate-900">{r.nome}</span>
            <span className={`text-right tabular-nums font-semibold ${!r.ditta && r.costo == null ? "text-amber-700" : ""}`}>
              {r.ditta ? t("Da contratto") : r.costo == null ? t("Costo da completare") : euro(r.costo)}
            </span>
            <span className="text-xs text-muted-foreground">
              {ore(Number(r.ore))}{r.costo_orario ? ` × ${euro(r.costo_orario)}/h` : r.ditta ? "" : r.emp ? ` · ${t("costo orario mancante")}` : ` · ${t("senza scheda dipendente")}`}
              {/* Chi non ha scheda dipendente prende il costo della voce di listino: è una stima,
                  la stessa che finisce nel rendiconto, e va detto che lo è (29/11/2026). */}
              {!r.ditta && !r.emp && r.costo_orario ? ` · ${t("stimato dal listino")}` : ""}
            </span>
            <span className="text-right text-xs text-muted-foreground">{t("costo")}</span>
            {conVendita && (
              <>
                <span className="text-xs text-blue-800">
                  {r.prezzo != null
                    ? `${t("Vendita {prezzo} · ricavo {ricavo}", { prezzo: `${euro(r.prezzo)}${UNITA[r.unita ?? ""] ?? ""}`, ricavo: euro(r.ricavo) })}${r.prezzo_fonte ? ` · ${t(DOVE_PREZZO[r.prezzo_fonte])}` : ""}`
                    : r.ditta ? (r.voce_ditta ? t("Prezzo della ditta da definire") : "")
                    : r.prezzo_fonte === "mancante" ? t("Prezzo delle ore da definire") : economia?.modo === "no" ? t("Ore non vendute a parte") : t("Vendita da impostare")}
                  {r.ditta && !r.voce_ditta && r.sub && puoModificare && data.order_id && (
                    <CollegaVoce tipo="ditta" id={r.sub} orderId={data.order_id} onFatto={aggiornaQuadro} />
                  )}
                </span>
                <span className={`text-right text-xs font-semibold tabular-nums ${(margine(r) ?? 0) < 0 ? "text-red-700" : "text-emerald-700"}`}>
                  {!permissions.canViewMargins || margine(r) == null ? "" : t("margine {importo}", { importo: euro(margine(r)) })}
                </span>
              </>
            )}
          </li>
        ))}
        {mezzi.map((m) => (
          <li key={m.mezzo_id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-1.5">
            <span className="min-w-0 truncate font-medium text-slate-900">{m.nome ?? t("Mezzo")}</span>
            <span className={`text-right tabular-nums font-semibold ${!m.noleggio && m.importo == null ? "text-amber-700" : ""}`}>
              {m.noleggio ? t("Da fattura") : m.importo == null ? t("Costo da completare") : euro(m.importo)}
            </span>
            <span className="text-xs text-muted-foreground">
              {ore(Number(m.ore))}{m.ore_stimate ? ` ${t("stimate")}` : ""}{m.noleggio ? ` · ${t("noleggio")}` : m.costo_orario != null ? ` × ${euro(m.costo_orario)}/h` : ` · ${t("costo orario mancante")}`}
            </span>
            <span className="text-right text-xs text-muted-foreground">{m.noleggio ? "" : <FonteCostoMezzo mezzoId={m.mezzo_id} haCosto={m.costo_orario != null} />}</span>
            {vedeImporti && (
              <>
                <span className="text-xs text-blue-800">
                  {m.prezzo != null
                    ? `${t("Nolo {prezzo} · ricavo {ricavo}", { prezzo: `${euro(m.prezzo)}${UNITA[m.unita ?? ""] ?? ""}`, ricavo: euro(m.ricavo) })}${m.prezzo_fonte ? ` · ${t(DOVE_PREZZO[m.prezzo_fonte])}` : ""}`
                    : m.voce_mezzo ? t("Prezzo del nolo da definire") : ""}
                  {!m.voce_mezzo && puoModificare && data.order_id && (
                    <CollegaVoce tipo="mezzo" id={m.mezzo_id} orderId={data.order_id} onFatto={aggiornaQuadro} />
                  )}
                </span>
                <span className={`text-right text-xs font-semibold tabular-nums ${m.ricavo != null && m.importo != null && m.ricavo - m.importo < 0 ? "text-red-700" : "text-emerald-700"}`}>
                  {permissions.canViewMargins && m.ricavo != null && m.importo != null ? t("margine {importo}", { importo: euro(Number(m.ricavo) - Number(m.importo)) }) : ""}
                </span>
              </>
            )}
          </li>
        ))}
        {voci.map((v) => (
          <li key={v.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-1.5">
            <span className="min-w-0 truncate font-medium text-slate-900">
              {v.codice ? <span className="mr-1 font-mono text-xs text-muted-foreground">{v.codice}</span> : null}{v.descrizione}
            </span>
            <span className="flex items-center justify-end gap-1 tabular-nums font-semibold">
              {costoVoce(v) == null ? <span className="font-normal text-muted-foreground">{t("costo")} —</span> : euro(costoVoce(v))}
              {puoCorreggere && <ModificaVoceRapportino id={v.id} rapportinoId={rapportinoId} nome={v.descrizione} reportVersion={correctionSource.data?.updated_at} />}
              {puoModificare && (
                <button type="button" aria-label={t("Togli {nome}", { nome: v.descrizione })} disabled={togli.isPending} onClick={() => togli.mutate(v.id)}
                  className="tap-compact rounded p-0.5 text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
              )}
            </span>
            <span className="text-xs text-muted-foreground">{Number(v.quantita).toLocaleString(intlCampo())} {v.unita}{v.costo_unitario != null ? ` × ${euro(v.costo_unitario)}` : ""}</span>
            <span className="text-right text-xs text-blue-800">{ricavoVoce(v) != null && vedeImporti ? t("ricavo {importo}", { importo: euro(ricavoVoce(v)) }) : ""}</span>
            {v.viaggio && (
              <span className="col-span-2 text-xs text-muted-foreground">
                {[[v.viaggio.carico, v.viaggio.scarico].filter(Boolean).join(" → "), v.viaggio.mezzo, v.viaggio.km != null && `${v.viaggio.km} km`, v.viaggio.ddt && `Bolla ${v.viaggio.ddt}`].filter(Boolean).join(" · ")}
              </span>
            )}
            {vedeImporti && v.prezzo_fonte !== undefined && (
              <span className={`col-span-2 text-[11px] ${v.prezzo_fonte ? COLORE_FONTE[v.prezzo_fonte] : "text-muted-foreground"}`}>
                {v.prezzo_fonte === "mancante" && v.vendita_unitaria == null ? t("Prezzo da definire") : etichettaPrezzo(v.prezzo_fonte)}
                {v.prezzo_a_mano && v.prezzo_fonte ? ` · ${t("modificato a mano")}${v.vendita_proposta != null ? ` (${t("listino {importo}", { importo: euro(v.vendita_proposta) })})` : ""}` : ""}
              </span>
            )}
          </li>
        ))}
      </ul>
      {puoAggiungere && (nuova ? (
        <form className="grid grid-cols-6 gap-1.5 border-t p-2" onSubmit={(e) => { e.preventDefault(); if (nuova.descrizione.trim() && datiViaggioValidi) aggiungi.mutate(nuova); }}>
          <CercaNelListino className="col-span-6" dove={{ rapportinoId }} onScegli={scegliDalListino} />
          {nuova.voce && (
            <p className="col-span-6 flex flex-wrap items-center gap-x-2 text-xs">
              <span className="font-medium">{nuova.voce.codice ? `${nuova.voce.codice} · ` : ""}{nuova.voce.descrizione}</span>
              {vedeImporti && <span className={COLORE_FONTE[nuova.voce.fonte]}>{etichettaPrezzo(nuova.voce.fonte)}{nuova.voce.prezzo != null ? ` ${euro(nuova.voce.prezzo)}` : ""}</span>}
              {aManoNuova && <span className="text-amber-700">· {t("prezzo modificato a mano")}</span>}
              {avvisoUnita(nuova.voce) && <span className="basis-full text-amber-700">{avvisoUnita(nuova.voce)}</span>}
              <button type="button" className="text-muted-foreground underline" onClick={() => setNuova({ ...VUOTA })}>{t("cambia")}</button>
            </p>
          )}
          {!nuova.voce && vociPronte.length > 0 && (
            <UniformSelect aria-label={t("Scegli la voce")} className="col-span-6 h-8 rounded-md border bg-background px-2 text-[13px]" value={vociPronte.find((v) => v.nome === nuova.descrizione)?.id ?? ""}
              onChange={(e) => { const v = vociPronte.find((x) => x.id === e.target.value); setNuova(v ? { ...nuova, descrizione: v.nome, unita: v.unita, quantita: unitaChilometro(v.unita) ? "" : "1", costo: v.costo_unitario?.toString() ?? "", vendita: v.vendita_unitaria?.toString() ?? "", viaggio: undefined } : { ...nuova, descrizione: "", viaggio: undefined }); }}>
              <option value="">{aMano ? t("Voci del rapportino, o scrivila sotto") : t("Voci del rapportino")}</option>
              {vociPronte.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
            </UniformSelect>
          )}
          {!nuova.voce && aMano && <Input aria-label={t("Descrizione voce")} placeholder={t("Oppure scrivi la voce (es. trasporto, nolo)")} className="col-span-6 h-8 text-[13px]" value={nuova.descrizione} onChange={(e) => setNuova({ ...nuova, descrizione: e.target.value })} />}
          <Input aria-label={unitaChilometro(nuova.unita) ? t("Km percorsi") : t("Quantità")} inputMode="decimal" placeholder={unitaChilometro(nuova.unita) ? "Km" : t("Q.tà")} className="col-span-1 h-8 px-1.5 text-[13px]" value={nuova.quantita} onChange={(e) => setNuova({ ...nuova, quantita: e.target.value })} />
          <Input aria-label={t("Unità")} placeholder={t("Unità")} className="col-span-1 h-8 px-1.5 text-[13px]" value={nuova.unita} onChange={(e) => setNuova({ ...nuova, unita: e.target.value })} />
          <Input aria-label={t("Costo unitario")} inputMode="decimal" placeholder={t("Costo €")} className="col-span-2 h-8 text-[13px]" value={nuova.costo} onChange={(e) => setNuova({ ...nuova, costo: e.target.value })} />
          {vedeImporti ? (
            <Input aria-label={t("Vendita unitaria")} inputMode="decimal" placeholder={nuova.voce?.fonte === "mancante" ? t("Prezzo da definire") : t("Vendita €")} className="col-span-2 h-8 text-[13px]" value={nuova.vendita} onChange={(e) => setNuova({ ...nuova, vendita: e.target.value })} />
          ) : <span className="col-span-2 self-center text-[11px] text-muted-foreground">{nuova.voce ? t("Prezzo dal listino") : ""}</span>}
          {(nuova.viaggio || voceTrasporto(nuova.descrizione, nuova.unita)) && (
            <div className="col-span-6">
              <CampiViaggioRapportino valore={nuova.viaggio ?? {}} quantitaInKm={unitaChilometro(nuova.unita)} onChange={(viaggio) => setNuova({ ...nuova, viaggio })} />
              {!datiViaggioValidi && <p className="mt-1 text-xs text-destructive">{t("Controlla quantità, chilometri e ore del viaggio.")}</p>}
            </div>
          )}
          <div className="col-span-6 flex justify-end gap-1.5">
            <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setNuova(null)}>{t("Annulla")}</Button>
            <Button type="submit" size="sm" className="h-7" disabled={aggiungi.isPending || !nuova.descrizione.trim() || !datiViaggioValidi || (!nuova.voce && !aMano && !vociPronte.some((v) => v.nome === nuova.descrizione))}>{t("Aggiungi")}</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setNuova({ ...VUOTA })} className="tap-compact flex w-full items-center gap-1 border-t px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-muted/40">
          <Plus className="h-3.5 w-3.5" /> {t("Aggiungi voce")}
        </button>
      ))}
      <dl className={`grid gap-2 border-t bg-muted/40 px-3 py-1.5 tabular-nums ${conVendita ? "grid-cols-4" : "grid-cols-2"}`}>
        <div><dt className="text-[11px] text-muted-foreground">{t("Ore")}</dt><dd className="font-semibold">{ore(totOre)}</dd></div>
        <div>
          <dt className="text-[11px] text-muted-foreground">{t("Costo")}{tot.completo ? "" : ` (${t("parziale")})`}</dt>
          <dd className={`font-semibold ${tot.completo ? "" : "text-amber-700"}`}>{euro(tot.costo)}</dd>
        </div>
        {conVendita && (
          <div>
            <dt className="text-[11px] text-muted-foreground">{t("Ricavo")}{tot.prezziDaDefinire ? ` (${t("parziale")})` : ""}</dt>
            <dd className={`font-semibold ${tot.prezziDaDefinire ? "text-amber-700" : ""}`}>{euro(tot.ricavo)}</dd>
          </div>
        )}
        {conVendita && permissions.canViewMargins && (
          <div>
            <dt className="text-[11px] text-muted-foreground">{t("Margine")}</dt>
            {tot.margine == null
              ? <dd className="text-xs font-semibold text-amber-700">{t("Incompleto: {elenco}", { elenco: [tot.mancano ? t(tot.mancano === 1 ? "{n} costo da completare" : "{n} costi da completare", { n: tot.mancano }) : "", tot.prezziDaDefinire ? t(tot.prezziDaDefinire === 1 ? "{n} prezzo da definire" : "{n} prezzi da definire", { n: tot.prezziDaDefinire }) : ""].filter(Boolean).join(", ") })}</dd>
              : <dd className={`font-semibold ${tot.margine < 0 ? "text-red-700" : "text-emerald-700"}`}>{euro(tot.margine)}{tot.marginePct != null ? <span className="ml-1 text-xs font-normal">({tot.marginePct.toLocaleString(intlCampo())}%)</span> : null}</dd>}
          </div>
        )}
      </dl>
      <DocumentiRapportino rapportinoId={rapportinoId} quadro={data} vedeImporti={vedeImporti} vedeMargini={!!permissions.canViewMargins} />
    </section>
  );
}

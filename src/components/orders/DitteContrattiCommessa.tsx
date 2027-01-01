import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
/**
 * Ditte, listino e contratti della commessa (31/10/2026, Dimora Torino).
 *
 * In un posto solo, fase per fase:
 *   · le voci del lavoro (dal computo, dal preventivo o aggiunte dal listino
 *     manodopera quando la fase è nata a mano) e quanto costano;
 *   · la ditta: quella assegnata, o quella proposta dalle commesse passate
 *     (chi ha sempre fatto quel lavoro), col costo previsto dalle voci;
 *   · per ogni ditta, il contratto di subappalto con l'elenco dei lavori
 *     (Allegato A) e gli importi da accettare, in PDF.
 * Il contratto nasce in bozza: firma, SAL e pagamenti restano nella scheda del
 * subappaltatore, dove c'erano già.
 */
import { COLONNA_SCHEDA_DITTA, nomeDittaSquadra } from "@/lib/subappaltatori/nomeDitta";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileSignature, FileText, Loader2, Plus, Trash2, Users, Wand2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { chiaveVociPreviste, useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import { conIva, prezzoValidoIl, variantiPerSquadre, vociListinoPerDitta, type VarianteCostoDitta } from "@/lib/orders/costoDitta";
import { useAssegnaAlleFasi } from "@/hooks/useAssegnaAlleFasi";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { invalidaSquadreCollegate } from "@/lib/manodopera/cacheSquadre";
import {
  type SottofaseLavoro, contrattoDellaDitta, contrattoPerFase, costoFaseDitta, dittaProposta, elencoDaAffidamenti, elencoDaSalvare, elencoLavoriDitta, periodoFasi, prezzoListinoPerDitta,
  rigaElencoRicalcolata, schedeSicurezzaDitta,
  type FaseStorica, type SchedaSicurezza,
} from "@/lib/orders/ditteLavori";
import { vesteContratto } from "@/lib/subappaltatori/vesteContratto";
import { modelloPredefinitoDellAzienda } from "../../../supabase/functions/_shared/condizioniArchivio";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";
import { clausoleArchivioDelContratto, valoriCampiDelContratto, testoComprende, totaleElencoLavori, unisciArticoliPersonalizzati, type DatiContrattoSubappalto, type RigaElencoLavori } from "@/lib/subappaltatori/contrattoSubappaltoHtml";
import { OfficeSelect } from "./OfficeSelect";
import { AbbinaListinoDialog } from "./AbbinaListinoDialog";
import { useAffidamentiCommessa } from "@/hooks/useAffidamentiCommessa";
import { AffidaVociDialog } from "./AffidaVociDialog";
import { LavorazioniAffidateDialog } from "@/components/subappaltatori/LavorazioniAffidateDialog";
import { MacrofasiSubappalto } from "@/components/subappaltatori/MacrofasiSubappalto";
import { AffidaContrattoDaCommessa, AffidaContrattoDialog, type ComputoDaLavorazioni } from "./AffidaContrattoDialog";
import { VarianteVociDialog } from "./VarianteVociDialog";
import { LavoriMisureSubDialog } from "@/components/subappaltatori/LavoriMisureSubDialog";
import type { SALSubappaltatore } from "@/types/subappaltatori";
import { VerbaleSalSubDialog } from "@/components/subappaltatori/VerbaleSalSubDialog";
import { chiaveAffidamenti, type AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";
import { useRegistroSubappaltoLocale } from "@/hooks/useRegistroSubappaltoLocale";
import { riepilogoOfferta } from "@/lib/subappaltatori/prezziOfferta";
import { nonPartecipa, type RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

// Tabelle recenti, non ancora tutte nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface Fase { id: string; name: string; position: number | null; start_date: string | null; end_date: string | null }
interface Assegnazione { costo_origine?: string | null; id: string; external_team_id: string | null; phase_id: string | null; cost_preventivo: number | null; vat_rate: number | null }
interface Ditta { id: string; name: string; vat_rate: number | null; subappaltatore_id: string | null; is_active?: boolean | null }
interface Tariffa { id: string; nome: string; codice: string | null; unita: string; costo: number; external_team_id?: string | null; subappaltatore_id?: string | null }
interface Contratto { id: string; subappaltatore_id: string; stato: string; numero_contratto: string | null; importo_contrattuale: number; oneri_sicurezza: number; firmato_il: string | null; elenco_lavori: unknown }
/** La scheda sicurezza della ditta: è lei che il contratto nomina, e ha i dati per il PDF. */
interface SchedaSic extends SchedaSicurezza { ragione_sociale: string; piva: string | null; indirizzo: string | null; email: string | null; pec: string | null }
const COLONNE_SCHEDA = "id, campo_subappaltatore_id, order_id, created_at, ragione_sociale, piva, indirizzo, email, pec";
const COLONNE_SCHEDA_PDF = "ragione_sociale, piva, codice_fiscale, indirizzo, email, pec, telefono, responsabile";

const oggi = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());

export function DitteContrattiCommessa({ orderId, aperto: apertoFuori, onAperto, onVaiAlSubappalto, senzaBottone = false }: {
  orderId: string;
  /** La porta sta in un menu di chi lo usa: qui resta solo la finestra. */
  senzaBottone?: boolean;
  /** Aperto da fuori: Silvio delle fasi porta qui per ditte, costi e voci dal listino. */
  aperto?: boolean; onAperto?: (v: boolean) => void;
  /** Porta alla scheda Subappalto, dove vivono le richieste d'offerta: è lo stesso registro. */
  onVaiAlSubappalto?: () => void;
}) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canEditOrders, canViewCosts } = usePermissions();
  const [apertoDentro, setApertoDentro] = useState(false);
  const aperto = apertoFuori ?? apertoDentro;
  const setAperto = (v: boolean) => { setApertoDentro(v); onAperto?.(v); };
  if (!canEditOrders || !canViewCosts) return null;
  return (
    <>
      {!senzaBottone && <Button variant="ghost" size="sm" className="h-8" onClick={() => setAperto(true)}>
        <Users className="mr-1.5 h-4 w-4" />{tr("Ditte e contratti")}
      </Button>}
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-[min(90rem,96vw)]">
          <DialogHeader>
            <DialogTitle>{tr("Ditte, listino e contratti")}</DialogTitle>
            <DialogDescription>
              {tr("Per ogni fase: i lavori dal listino, chi li fa e quanto costano. Poi, per ogni ditta, il contratto con l’elenco dei lavori.")}
            </DialogDescription>
          </DialogHeader>
          {aperto && companyId && <Contenuto orderId={orderId} companyId={companyId}
            onVaiAlSubappalto={onVaiAlSubappalto && (() => { setAperto(false); onVaiAlSubappalto(); })} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Contenuto({ orderId, companyId, onVaiAlSubappalto }: { orderId: string; companyId: string; onVaiAlSubappalto?: () => void }) {
  const tr = useT();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { canViewSubappaltatoriAmministrazione, solaLettura } = usePermissions();
  const voci = useVociPrevisteFasi(orderId, true);
  const affidamenti = useAffidamentiCommessa(orderId);
  const dati = useQuery({
    queryKey: ["ditte-contratti-commessa", companyId, orderId],
    queryFn: async () => {
      const [fasi, assegnazioni, ditte, storico, varianti, contratti, schede, sottofasi, anagrafiche] = await Promise.all([
        db.from("order_work_phases").select("id, name, position, start_date, end_date").eq("order_id", orderId).eq("company_id", companyId).order("position"),
        db.from("order_external_teams").select("id, external_team_id, phase_id, cost_preventivo, vat_rate, costo_origine").eq("order_id", orderId),
        db.from("external_teams").select(`id, name, vat_rate, subappaltatore_id, kind, is_active, ${COLONNA_SCHEDA_DITTA}`).eq("company_id", companyId).order("name"),
        // Le fasi date alle ditte nelle altre commesse: chi fa sempre quel lavoro.
        db.from("order_external_teams").select("external_team_id, fase:order_work_phases(name), ordine:orders!inner(company_id)")
          .eq("ordine.company_id", companyId).neq("order_id", orderId).not("phase_id", "is", null).limit(3000),
        loadCatalogPages<VarianteCostoDitta & { id: string }>((from, to) => db.from("tariffa_costi_varianti").select("id, tariffa_id, external_team_id, subappaltatore_id, costo, is_default, attivo, sort_order, valid_from, valid_to, created_at").eq("company_id", companyId).order("id").range(from, to)),
        db.from("contratti_subappalto").select("id, subappaltatore_id, stato, numero_contratto, importo_contrattuale, oneri_sicurezza, firmato_il, elenco_lavori").eq("order_id", orderId).eq("company_id", companyId),
        db.from("subappaltatori_sicurezza").select(COLONNE_SCHEDA).eq("company_id", companyId).not("campo_subappaltatore_id", "is", null),
        db.from("order_work_phases").select("id, sottofasi:order_work_subphases(id, phase_id, name, position)").eq("order_id", orderId),
        // Anche i subappaltatori senza squadra operativa: una ditta appena creata deve comparire
        // qui da sola, senza il giro da «Assegna → Ditta» (29/11/2026). Il ponte lo crea la RPC.
        db.from("subappaltatori").select("id, ragione_sociale, is_active").eq("company_id", companyId).order("ragione_sociale").limit(2000),
      ]);
      for (const r of [fasi, assegnazioni, ditte, storico, contratti, schede, sottofasi, anagrafiche]) if (r.error) throw r.error;
      return {
        sottofasi: ((sottofasi.data ?? []) as Array<{ sottofasi: SottofaseLavoro[] | null }>).flatMap((f) => f.sottofasi ?? []),
        fasi: (fasi.data ?? []) as Fase[],
        assegnazioni: (assegnazioni.data ?? []) as Assegnazione[],
        ditte: ((ditte.data ?? []) as Array<Ditta & { kind: string }>).filter((d) => d.kind !== "interna").map((d) => ({ ...d, name: nomeDittaSquadra(d) ?? d.name })),
        storico: ((storico.data ?? []) as Array<{ external_team_id: string | null; fase: { name: string } | null }>)
          .filter((s) => s.external_team_id && s.fase?.name)
          .map((s) => ({ external_team_id: s.external_team_id!, fase: s.fase!.name })) as FaseStorica[],
        // Il prezzo scritto sull'anagrafica della ditta vale anche per la sua squadra.
        // Solo i prezzi accesi e validi oggi, come in «Aggiungi manodopera» e nel database.
        varianti: variantiPerSquadre(varianti.filter((v) => v.attivo !== false && prezzoValidoIl(v)), (ditte.data ?? []) as Ditta[]),
        contratti: (contratti.data ?? []) as Contratto[],
        schede: (schede.data ?? []) as SchedaSic[],
        senzaSquadra: ((anagrafiche.data ?? []) as Array<{ id: string; ragione_sociale: string; is_active: boolean | null }>)
          .filter((a) => a.is_active !== false && !((ditte.data ?? []) as Ditta[]).some((t) => t.subappaltatore_id === a.id)),
      };
    },
  });
  const tariffe = useQuery({
    queryKey: ["listino-manodopera-voci", companyId],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Tariffa[]> => {
      const data = await loadCatalogPages<Record<string, unknown> & { id: string }>((from, to) => db.from("tariffe_aziendali")
        .select("id, nome, codice, unita, unita_fatturazione, prezzo_costo, costo_interno, costo_default, attiva, attivo, external_team_id, subappaltatore_id")
        .eq("company_id", companyId).order("nome").order("id").range(from, to));
      return data
        .filter((t) => t.attiva !== false && t.attivo !== false)
        .map((t) => ({
          id: t.id as string, nome: (t.nome as string) ?? "", codice: (t.codice as string | null) ?? null,
          unita: unitaTariffa(t as never), costo: costoTariffa(t as never) ?? 0,
          external_team_id: (t.external_team_id as string | null) ?? null, subappaltatore_id: (t.subappaltatore_id as string | null) ?? null,
        }));
    },
  });

  const [scelte, setScelte] = useState<Record<string, string>>({});
  const [vociAperte, setVociAperte] = useState<string | null>(null);
  const [abbinaAperto, setAbbinaAperto] = useState(false);
  const [affidaAperto, setAffidaAperto] = useState(false);
  // Il codice della commessa per il titolo di «Assegna lavorazioni»: si legge solo quando serve.
  const codice = useQuery({ queryKey: ["codice-commessa", orderId], enabled: affidaAperto, queryFn: async () => {
    const { data, error } = await supabase.from("orders").select("order_code").eq("id", orderId).maybeSingle();
    if (error) throw error;
    return data?.order_code ?? null;
  } });
  const [faseAffidamento, setFaseAffidamento] = useState<string | null>(null);
  /** Aperto, ed eventualmente già pieno delle voci di un'offerta ricevuta («Usa offerta»). */
  const [affidaContratto, setAffidaContratto] = useState<null | { partenza?: ComputoDaLavorazioni }>(null);
  // Le richieste d'offerta della commessa stanno in UN registro solo (29/11/2026): quelle salvate
  // da qui si trovano nella scheda Subappalto e viceversa. Prima da questo pannello si poteva solo
  // scaricare il PDF, e la richiesta non esisteva per nessuno.
  const { registro, aggiorna, disponibile: registroPronto } = useRegistroSubappaltoLocale(companyId, orderId, user?.id);
  const richiesteAperte = registro.richieste.filter((r) => !(r.offerta?.contrattoId ?? r.contrattoId));
  const contoRichieste = {
    bozze: richiesteAperte.filter((r) => !r.inviataIl && !r.offerta).length,
    inAttesa: richiesteAperte.filter((r) => r.inviataIl && !r.offerta && !nonPartecipa(r)).length,
    daCompletare: richiesteAperte.filter((r) => r.offerta && riepilogoOfferta(r.righe, r.offerta.prezzi).scoperte > 0).length,
    conOfferta: richiesteAperte.filter((r) => r.offerta && riepilogoOfferta(r.righe, r.offerta.prezzi).scoperte === 0).length,
  };
  const offerteDaUsare = registro.richieste.filter((r) => r.offerta && !r.offerta.contrattoId && !r.contrattoId);
  /** Il contratto parte dalle sole voci che la ditta ha quotato: una voce senza prezzo non entra. */
  const contrattoDallOfferta = (r: RichiestaDaLavorazioni) => setAffidaContratto({ partenza: {
    ambiti: [],
    voci: r.righe.filter((v) => v.ambito.startsWith("v:") && r.offerta?.prezzi[v.id] != null).map((v) => v.ambito.slice(2)),
    offerta: r,
  } });
  const invalida = () => {
    void qc.invalidateQueries({ queryKey: ["ditte-contratti-commessa", companyId, orderId] });
    void qc.invalidateQueries({ queryKey: chiaveVociPreviste(companyId, orderId) });
    void qc.invalidateQueries({ queryKey: chiaveAffidamenti(orderId) });
    // Le fasi della commessa (ditte, previsti, voci): le chiavi vere, come useAssegnaAlleFasi.
    refreshWorkQueries(qc, orderId, companyId);
    // Assegnando una ditta senza squadra ne nasce una: va vista anche dalle altre pagine.
    void qc.invalidateQueries({ queryKey: ["assignment-companies", companyId] });
    void invalidaSquadreCollegate(qc);
  };

  const d = dati.data;
  const listaVoci = useMemo(() => voci.data ?? [], [voci.data]);
  const nomeDitta = (id: string | null) => d?.ditte.find((x) => x.id === id)?.name ?? tr("Ditta");

  // Fase per fase: ditte assegnate, ditta proposta e costo previsto dalle voci.
  const righe = useMemo(() => (d ? d.fasi.map((f) => {
    const assegnate = d.assegnazioni.filter((a) => a.phase_id === f.id && a.external_team_id);
    const proposta = assegnate.length ? null : dittaProposta(f.name, d.storico);
    const dittaId = assegnate[0]?.external_team_id ?? scelte[f.id] ?? proposta?.external_team_id ?? "";
    const costo = costoFaseDitta(f.id, listaVoci, dittaId || null, d.varianti);
    const nVoci = listaVoci.filter((v) => v.phase_id === f.id).length;
    // Assegnata ma senza previsto: lo si può prendere dalle voci.
    const senzaPrevisto = assegnate.filter((a) => !Number(a.cost_preventivo));
    return { f, assegnate, proposta, dittaId, costo, nVoci, senzaPrevisto };
  }) : []), [d, listaVoci, scelte]);

  const daApplicare = righe.filter((r) => (!r.assegnate.length && r.dittaId) || (r.senzaPrevisto.length === 1 && r.assegnate.length === 1 && r.costo > 0));

  // Quante righe sono già entrate: se una si ferma, il messaggio lo dice (le prime restano salvate).
  const fatteApplica = useRef({ n: 0 }).current;
  const applica = useMutation({
    mutationFn: async () => {
      fatteApplica.n = 0;
      for (const r of daApplicare) {
        const ditta = d!.ditte.find((x) => x.id === r.dittaId);
        const previsto = r.costo > 0 ? conIva(r.costo, ditta?.vat_rate ?? 0) : 0;
        if (!r.assegnate.length && r.dittaId.startsWith("sub:")) {
          // Ditta senza squadra operativa: il ponte lo crea il database, che controlla il permesso,
          // riusa la squadra se esiste già e non ne fa due per la stessa ditta.
          const { data: riga, error } = await db.rpc("commessa_assegna_subappaltatore", {
            p_order_id: orderId, p_subappaltatore_id: r.dittaId.slice(4), p_phase_id: r.f.id,
            p_cost_preventivo: previsto, p_cost_consuntivo: 0,
          });
          if (error) throw new Error(error.code === "42501" ? tr("non hai il permesso di assegnare le ditte alle fasi") : error.message);
          // L'origine del costo la RPC non la conosce: si scrive dopo, come fa «Assegna».
          if (riga) await db.from("order_external_teams").update({ costo_origine: "preventivo" }).eq("id", riga);
        } else if (!r.assegnate.length) {
          // Sempre «preventivo»: così il previsto segue le voci anche se arrivano dopo (prima, a 0 €, restava 0 per sempre).
          const { error } = await db.from("order_external_teams").insert({
            order_id: orderId, external_team_id: r.dittaId, phase_id: r.f.id, total_cost: 0, cost_preventivo: previsto, is_paid: false,
            costo_origine: "preventivo",
          });
          if (error) throw new Error(error.code === "42501" ? tr("non hai il permesso di assegnare le ditte alle fasi") : error.message);
        } else {
          const { data: toccate, error } = await db.from("order_external_teams").update({ cost_preventivo: previsto, costo_origine: "preventivo" }).eq("id", r.senzaPrevisto[0].id).select("id");
          if (error) throw error;
          // Nessuna riga toccata = la regola di accesso l'ha esclusa: non è salvato, e lo si dice.
          if (!toccate?.length) throw new Error(tr("non hai il permesso di scrivere il costo previsto delle ditte"));
        }
        fatteApplica.n += 1;
      }
    },
    onSuccess: () => { toast.success(tr("Ditte e costi previsti assegnati")); setScelte({}); invalida(); },
    onError: (e: Error) => {
      toast.error(fatteApplica.n
        ? tr("Assegnate {n} fasi su {totale}, poi si è fermato: {errore}. Riprova per le altre.", { n: fatteApplica.n, totale: daApplicare.length, errore: e.message })
        : tr("Non ho assegnato le ditte: {errore}", { errore: e.message }));
      invalida();
    },
  });

  if (dati.isLoading || voci.isLoading) return <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin" />;
  if (dati.isError || voci.isError || !d)
    return <p role="alert" className="text-sm text-destructive">{tr("Non riesco a caricare fasi e ditte.")} <button className="underline" onClick={() => { void dati.refetch(); void voci.refetch(); }}>{tr("Riprova")}</button></p>;


  // Le ditte della commessa, per i contratti.
  // Anche le ditte che hanno un contratto su questa commessa senza fasi assegnate (contratto fatto dalla scheda).
  const conContratto = d.ditte.filter((t) => t.subappaltatore_id && contrattoDellaDitta(t.subappaltatore_id, d.contratti, d.schede)).map((t) => t.id);
  const ditteCommessa = [...new Set([...d.assegnazioni.map((a) => a.external_team_id).filter((x): x is string => !!x), ...conContratto])]
    .map((id) => ({ id, fasi: [...new Set(d.assegnazioni.filter((a) => a.external_team_id === id && a.phase_id).map((a) => a.phase_id!))] }));

  return (
    <div className="space-y-5">
      {(listaVoci.length > 0 || (canViewSubappaltatoriAmministrazione && !solaLettura)) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border px-3 py-2 text-sm">
          {/* Lo stato vero delle richieste della commessa, non una promessa: sono le stesse
              che si vedono nella scheda Subappalto, perché il registro è uno (29/11/2026). */}
          <span className="min-w-0 flex-1 basis-60">
            {!registroPronto || !richiesteAperte.length
              ? tr("Nessuna richiesta d’offerta aperta: preparane una, o conferma i prezzi e crea il computo del contratto.")
              : [
                contoRichieste.bozze && tr(contoRichieste.bozze === 1 ? "1 richiesta in bozza" : "{n} richieste in bozza", { n: contoRichieste.bozze }),
                contoRichieste.inAttesa && tr(contoRichieste.inAttesa === 1 ? "1 richiesta in attesa di risposta" : "{n} richieste in attesa di risposta", { n: contoRichieste.inAttesa }),
                contoRichieste.conOfferta && tr(contoRichieste.conOfferta === 1 ? "1 offerta da mettere a contratto" : "{n} offerte da mettere a contratto", { n: contoRichieste.conOfferta }),
                contoRichieste.daCompletare && tr(contoRichieste.daCompletare === 1 ? "1 offerta con prezzi da completare" : "{n} offerte con prezzi da completare", { n: contoRichieste.daCompletare }),
              ].filter(Boolean).join(" · ")}
          </span>
          {onVaiAlSubappalto && <Button size="sm" variant="ghost" onClick={onVaiAlSubappalto}>{tr("Vedi richieste")}</Button>}
          {listaVoci.length > 0 && <Button size="sm" variant="outline" onClick={() => { setFaseAffidamento(null); setAffidaAperto(true); }} title={tr("Attività e prezzi distinti sulla stessa voce del computo")}>{tr("Assegna lavorazioni")}</Button>}
          {canViewSubappaltatoriAmministrazione && !solaLettura && <Button size="sm" onClick={() => setAffidaContratto({})}>{tr("Prezzi e contratto")}</Button>}
        </div>
      )}
      {affidaContratto && (
        <AffidaContrattoDialog key={affidaContratto.partenza?.offerta?.id ?? "nuovo"}
          orderId={orderId} companyId={companyId} fasi={d.fasi} sottofasi={d.sottofasi} voci={listaVoci} contratti={d.contratti} schede={d.schede}
          partenza={affidaContratto.partenza}
          dittaFissa={affidaContratto.partenza?.offerta
            ? { id: affidaContratto.partenza.offerta.dittaId, nome: affidaContratto.partenza.offerta.ditta } : undefined}
          offerte={offerteDaUsare} aperte={richiesteAperte} onCaricaOfferta={contrattoDallOfferta}
          suRichiesta={registroPronto ? async (r) => {
            await aggiorna({ tipo: "crea", richiesta: r });
            setAffidaContratto(null);
            toast.success(tr("Richiesta salvata in bozza."), { description: tr("La trovi nella scheda Subappalto, fra le richieste d’offerta della commessa.") });
          } : undefined}
          onContrattoSalvato={(contrattoId) => {
            const origine = affidaContratto.partenza?.offerta;
            if (origine) {
              void aggiorna({ tipo: "contratto", id: origine.id, contrattoId, daOfferta: true })
                .catch(() => toast.warning(tr("Contratto salvato. La richiesta resta aperta: riprova a chiuderla dalla scheda Subappalto.")));
            }
          }}
          onChiudi={() => setAffidaContratto(null)} onFatto={invalida} />
      )}
      {affidaAperto && (
        <AffidaVociDialog orderId={orderId} companyId={companyId} fasi={d.fasi} titolo={codice.data ?? undefined}
          voci={listaVoci.filter((v) => !faseAffidamento || v.phase_id === faseAffidamento).map((v) => ({ id: v.id, phase_id: v.phase_id, descrizione: v.descrizione, unita: v.unita, quantita: v.quantita, importo: v.importo, costo_materiali: v.costo_materiali, costo_manodopera: v.costo_manodopera }))}
          onChiudi={() => setAffidaAperto(false)} onCambio={invalida} />
      )}
      {tariffe.isError && (
        <p role="alert" className="text-sm text-destructive">
          {tr("Il listino manodopera non si è caricato: senza, non si aggiungono voci e non si collegano al listino.")}{" "}
          <button type="button" className="underline" onClick={() => void tariffe.refetch()}>{tr("Riprova")}</button>
        </p>
      )}
      {/* Lotto 3 (10/11/2026): senza la voce del listino il prezzo della ditta non arriva al contratto. */}
      {listaVoci.some((v) => !v.tariffa_id) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">
            {tr("{n} voci su {totale} non sono collegate al listino: per quelle il contratto non trova il prezzo della ditta.", { n: listaVoci.filter((v) => !v.tariffa_id).length, totale: listaVoci.length })}
          </span>
          <Button size="sm" variant="outline" className="bg-white" disabled={tariffe.isLoading || tariffe.isError} onClick={() => setAbbinaAperto(true)}>{tr("Collega al listino")}</Button>
        </div>
      )}
      {abbinaAperto && (
        <AbbinaListinoDialog orderId={orderId} companyId={companyId}
          voci={listaVoci.map((v) => ({ id: v.id, phase_id: v.phase_id, descrizione: v.descrizione, unita: v.unita, origine_codice: v.origine_codice ?? null, tariffa_id: v.tariffa_id, quantita: v.quantita, importo: v.importo }))}
          fasi={d.fasi} listino={tariffe.data ?? []}
          onChiudi={() => setAbbinaAperto(false)} onFatto={() => { setAbbinaAperto(false); invalida(); }} />
      )}
      <section aria-label={tr("Fasi, voci e ditte")} className="space-y-2">
        <p className="text-sm text-muted-foreground">{tr("Per più subappaltatori sulla stessa voce usa «Più ditte e attività»: ognuno avrà la propria attività, quantità e prezzo. La scelta della ditta per l’intera fase resta singola.")}</p>
        <ul className="divide-y rounded-lg border">
          {righe.map((r) => (
            <li key={r.f.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{r.f.name}</p>
                  <button type="button" className="text-xs text-blue-700 hover:underline" onClick={() => setVociAperte(vociAperte === r.f.id ? null : r.f.id)}>
                    {r.nVoci ? tr(r.nVoci === 1 ? "{n} voce · lavoro {importo}" : "{n} voci · lavoro {importo}", { n: r.nVoci, importo: r.costo > 0 ? formatCurrency(r.costo) : tr("da verificare") }) : tr("Nessuna voce: aggiungile dal listino")}
                  </button>
                </div>
                <div className="flex min-w-[16rem] flex-wrap items-center justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={!r.nVoci}
                    aria-label={tr("Più ditte per {fase}", { fase: r.f.name })}
                    title={tr(r.nVoci ? "Assegna attività e prezzi distinti sulle voci della fase" : "Aggiungi prima una voce dal computo o dal listino")}
                    onClick={() => { setFaseAffidamento(r.f.id); setAffidaAperto(true); }}>
                    {tr("Più ditte e attività")}
                  </Button>
                  {r.assegnate.length ? (
                    <div className="text-right text-xs">
                      {r.assegnate.map((a) => {
                        const dalContratto = a.costo_origine === "contratto";
                        const previsto = Number(a.cost_preventivo);
                        if (!previsto && dalContratto && r.assegnate.some((altra) =>
                          altra.external_team_id === a.external_team_id && altra.costo_origine === "contratto" && Number(altra.cost_preventivo) > 0)) return null;
                        const anagrafica = d.ditte.find((ditta) => ditta.id === a.external_team_id)?.subappaltatore_id ?? null;
                        const accordo = dalContratto && contrattoDellaDitta(anagrafica, d.contratti, d.schede);
                        return (
                          <p key={a.id}>
                            <span className="font-medium">{nomeDitta(a.external_team_id)}</span>
                            {" · "}{previsto
                              ? tr(accordo ? "previsto da contratto {importo}" : "previsto {importo}", { importo: formatCurrency(previsto) })
                              : <span className="text-amber-800">{tr("senza previsto")}{r.costo > 0 && r.assegnate.length === 1 ? ` → ${formatCurrency(r.costo)}` : ""}</span>}
                            {r.assegnate.length === 1 && !dalContratto && previsto > 0 && r.costo > 0
                              && Math.abs(conIva(r.costo, a.vat_rate ?? 0) - previsto) > Math.max(1, r.costo * 0.01) && (
                              <span role="img" aria-label={tr("Diverso dalle voci: a listino {importo}", { importo: formatCurrency(r.costo) })} title={tr("Le voci valgono {importo} a listino: resta il previsto scritto", { importo: formatCurrency(r.costo) })}
                                className="ml-1 inline-block h-2 w-2 rounded-full bg-red-600 align-middle" />
                            )}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <OfficeSelect
                        label={tr("Ditta per l’intera fase {fase}", { fase: r.f.name })}
                        className="h-9 max-w-[14rem]"
                        value={r.dittaId}
                        onValueChange={(v) => setScelte((s) => ({ ...s, [r.f.id]: v }))}
                        options={[
                          { value: "", label: tr("Nessuna ditta") },
                          ...d.ditte
                            .filter((x) => x.is_active !== false || x.id === r.dittaId)
                            .map((x) => ({
                              value: x.id,
                              label: `${x.name}${x.is_active === false ? ` ${tr("(disattivata)")}` : ""}`,
                            })),
                          ...d.senzaSquadra.map((x) => ({ value: `sub:${x.id}`, label: x.ragione_sociale })),
                        ]}
                      />
                      {r.proposta && r.dittaId === r.proposta.external_team_id && (
                        <Badge variant="outline" className="border-sky-200 bg-sky-50 text-[11px] text-sky-900" title={tr("Ha fatto «{fase}» in altre commesse", { fase: r.proposta.come })}>
                          <Wand2 className="mr-1 h-3 w-3" />{tr("come in «{fase}»", { fase: r.proposta.come })}
                        </Badge>
                      )}
                    </>
                  )}
                </div>
              </div>
              {vociAperte === r.f.id && (
                <VociFase orderId={orderId} companyId={companyId} fase={r.f} voci={listaVoci.filter((v) => v.phase_id === r.f.id)} tariffe={tariffe.data ?? []} caricoTariffe={tariffe.isLoading} onCambio={invalida}
                  ditta={r.assegnate[0] ? { squadraId: r.assegnate[0].external_team_id, anagraficaId: d.ditte.find((x) => x.id === r.assegnate[0].external_team_id)?.subappaltatore_id ?? null } : null} />
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {tr("Il previsto parte dai prezzi di listino. Confermando il computo si aggiorna con i prezzi concordati per la ditta.")}
          </p>
          <Button size="sm" disabled={!daApplicare.length || applica.isPending} onClick={() => applica.mutate()}>
            {applica.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />}
            {daApplicare.length ? tr("Assegna ditte e costi ({n})", { n: daApplicare.length }) : tr("Nessuna modifica da applicare")}
          </Button>
        </div>
      </section>

      <section aria-label={tr("Contratti delle ditte")} className="space-y-2">
        <h3 className="text-sm font-semibold">{tr("Contratti di subappalto")}</h3>
        {!canViewSubappaltatoriAmministrazione || solaLettura ? (
          <p className="text-sm text-muted-foreground">
            {solaLettura ? tr("Sei in sola lettura: i contratti si creano e modificano da chi ha i permessi.") : tr("Per vedere e creare i contratti serve il permesso «Amministrazione subappaltatori»: chiedilo all'amministratore.")}
          </p>
        ) : !ditteCommessa.length ? (
          <p className="text-sm text-muted-foreground">{tr("Nessuna ditta sulle fasi: scegli la ditta qui sopra, poi «Assegna ditte e costi». Il contratto nasce da lì.")}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {ditteCommessa.map((x) => {
              const ditta: Ditta = d.ditte.find((t) => t.id === x.id) ?? { id: x.id, name: nomeDitta(x.id), vat_rate: 0, subappaltatore_id: null };
              const contratto = contrattoDellaDitta(ditta.subappaltatore_id ?? null, d.contratti, d.schede);
              // Lotto 5: se la ditta ha voci affidate, il contratto nasce da quelle (con le loro quantità e i loro prezzi),
              // non da tutte le voci delle sue fasi, che possono essere divise con altre ditte.
              const dalleQuote = elencoDaAffidamenti(d.fasi, listaVoci, affidamenti.data ?? [], ditta.subappaltatore_id ?? null, contratto?.id ?? null);
              return (
              <ContrattoDitta
                key={x.id}
                orderId={orderId}
                companyId={companyId}
                ditta={ditta}
                fasi={d.fasi}
                assegnazioni={d.assegnazioni.filter((a) => a.external_team_id === x.id && a.phase_id)}
                fasiIntere={x.fasi.filter((faseId) => !d.assegnazioni.some((a) => a.phase_id === faseId && a.external_team_id && a.external_team_id !== x.id))}
                daAffidamenti={dalleQuote.length > 0}
                quote={(affidamenti.data ?? []).filter((a) => a.subappaltatore_id === ditta.subappaltatore_id && (a.stato === "bozza" || (!!contratto && a.contratto_id === contratto.id)))}
                vociCommessa={listaVoci}
                elenco={dalleQuote.length ? dalleQuote : elencoLavoriDitta(d.fasi, listaVoci, x.fasi, x.id, d.varianti, {
                  sottofasi: d.sottofasi,
                  // Il previsto delle assegnazioni è con l'IVA della ditta: nel contratto va senza.
                  previstoFase: new Map(d.assegnazioni.filter((a) => a.external_team_id === x.id && a.phase_id)
                    .map((a) => [a.phase_id as string, (Number(a.cost_preventivo) || 0) / (1 + (Number(a.vat_rate) || 0) / 100)])),
                })}
                periodo={periodoFasi(d.fasi, x.fasi)}
                nomiFasi={d.fasi.filter((f) => x.fasi.includes(f.id)).map((f) => f.name)}
                contratto={contratto}
                schede={schedeSicurezzaDitta(ditta.subappaltatore_id ?? null, d.schede, orderId)}
                tariffe={tariffe.data ?? []}
                varianti={d.varianti}
                onCambio={invalida}
              />
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Le voci di una fase, con l'aggiunta dal listino manodopera. */
function VociFase({ orderId, companyId, fase, voci, tariffe, caricoTariffe, onCambio, ditta = null }: {
  orderId: string; companyId: string; fase: Fase;
  /** La ditta che fa la fase: le sue voci proprie si propongono, quelle delle altre ditte mai. */
  ditta?: { squadraId: string | null; anagraficaId: string | null } | null;
  voci: Array<{ id: string; descrizione: string; unita: string | null; quantita: number; costo_manodopera: number; origine: string; origine_codice: string | null }>;
  tariffe: Tariffa[]; caricoTariffe: boolean; onCambio: () => void;
}) {
  const tr = useT();
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<Tariffa | null>(null);
  const [quantita, setQuantita] = useState("1");
  const trovate = cerca.trim().length < 2 ? [] : vociListinoPerDitta(tariffe, ditta)
    .filter((t) => `${t.codice ?? ""} ${t.nome}`.toLowerCase().includes(cerca.trim().toLowerCase())).slice(0, 8);
  const q = Number(quantita.replace(",", "."));
  const aggiungi = useMutation({
    mutationFn: async () => {
      if (!scelta || !(q > 0)) throw new Error(tr("Scegli la voce e la quantità"));
      const { error } = await db.from("order_work_phase_voci").insert({
        company_id: companyId, order_id: orderId, phase_id: fase.id, position: voci.length + 1,
        descrizione: scelta.nome, unita: scelta.unita, quantita: q, costo_manodopera: scelta.costo, costo_materiali: 0,
        tariffa_id: scelta.id, origine: "listino", origine_id: crypto.randomUUID(), origine_codice: scelta.codice,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(tr("Voce aggiunta dal listino")); setScelta(null); setCerca(""); setQuantita("1"); onCambio(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const togli = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("order_work_phase_voci").delete().eq("id", id).eq("origine", "listino");
      if (error) throw error;
    },
    onSuccess: onCambio,
    onError: (e: Error) => toast.error(tr("Voce non tolta: {errore}", { errore: e.message })),
  });
  return (
    <div className="space-y-2 rounded-lg bg-muted/30 p-2.5">
      {voci.length > 0 && (
        <table className="w-full text-xs">
          <tbody>
            {voci.map((v) => (
              <tr key={v.id} className="border-b last:border-0">
                <td className="py-1 pr-2">{v.origine_codice ? <span className="text-muted-foreground">{v.origine_codice} · </span> : null}{v.descrizione}</td>
                <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums">{v.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 3 })} {v.unita ?? ""}</td>
                <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums">{formatCurrency(v.costo_manodopera)}</td>
                <td className="whitespace-nowrap py-1 text-right tabular-nums">{formatCurrency(v.quantita * v.costo_manodopera)}</td>
                <td className="w-7 py-1 text-right">
                  {v.origine === "listino" && (
                    <button type="button" aria-label={tr("Togli {nome}", { nome: v.descrizione })} className="text-muted-foreground hover:text-destructive" disabled={togli.isPending} onClick={() => togli.mutate(v.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {/* Verificato sui dati veri (29/11/2026): la gran parte delle fasi non ha voci, e in diverse
          aziende il listino manodopera è vuoto. Prima qui c'era solo una casella di ricerca che non
          trovava niente e non diceva perché. */}
      {!caricoTariffe && !tariffe.length && <p className="text-xs text-amber-900">
        {tr("Il listino manodopera è vuoto: le lavorazioni e i loro costi si creano in «Manodopera e Mezzi → Listino», poi si aggiungono qui.")}
      </p>}
      {!caricoTariffe && tariffe.length > 0 && !vociListinoPerDitta(tariffe, ditta).length && <p className="text-xs text-muted-foreground">
        {tr("Il listino ha solo voci riservate ad altre ditte: per questa fase non c’è niente da aggiungere.")}
      </p>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Input aria-label={tr("Cerca nel listino per {fase}", { fase: fase.name })} placeholder={caricoTariffe ? tr("Carico il listino…") : tr("Cerca nel listino (nome o codice)")} value={scelta ? `${scelta.codice ? `${scelta.codice} · ` : ""}${scelta.nome}` : cerca}
            onChange={(e) => { setScelta(null); setCerca(e.target.value); }} className="h-9" />
          {!scelta && trovate.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-popover text-sm shadow" aria-label="Voci trovate nel listino">
              {trovate.map((t) => (
                <li key={t.id}>
                  <button type="button" className="flex w-full justify-between gap-2 px-2 py-1.5 text-left hover:bg-muted" onClick={() => setScelta(t)}>
                    <span className="min-w-0 truncate">{t.codice ? `${t.codice} · ` : ""}{t.nome}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatCurrency(t.costo)}/{t.unita}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Input aria-label={tr("Quantità")} className="h-9 w-24" inputMode="decimal" value={quantita} onChange={(e) => setQuantita(e.target.value)} />
        <Button size="sm" variant="outline" className="h-9" disabled={!scelta || !(q > 0) || aggiungi.isPending} onClick={() => aggiungi.mutate()}>
          <Plus className="mr-1 h-4 w-4" />{tr("Aggiungi")}{scelta && q > 0 ? ` · ${formatCurrency(scelta.costo * q)}` : ""}
        </Button>
      </div>
      {!scelta && cerca.trim().length >= 2 && !trovate.length && <p className="text-xs text-muted-foreground">
        {tr("Nessuna voce del listino per «{cerca}».", { cerca: cerca.trim() })}
      </p>}
    </div>
  );
}

/** Il contratto di una ditta: crearlo in bozza con l'elenco dei lavori, aggiornarlo, scaricare il PDF. */
function ContrattoDitta({ orderId, companyId, ditta, elenco, periodo, nomiFasi, contratto, schede, tariffe, varianti, onCambio, fasi = [], assegnazioni = [], fasiIntere = [], daAffidamenti = false, quote = [], vociCommessa = [] }: {
  /** Le quote della ditta (nel contratto e in bozza) e le voci della commessa: per la variante sulle voci (lotto 8). */
  quote?: AffidamentoChiFaCosa[]; vociCommessa?: Array<{ id: string; descrizione: string; unita: string | null; quantita: number }>;
  orderId: string; companyId: string; ditta: Ditta; elenco: RigaElencoLavori[];
  /** L'elenco viene dalle voci affidate alla ditta (lotto 5), non da tutte le voci delle sue fasi. */
  daAffidamenti?: boolean;
  /** Tutte le fasi della commessa e le assegnazioni di questa ditta: il contratto firmato diventa il loro previsto. */
  fasi?: Fase[]; assegnazioni?: Assegnazione[]; fasiIntere?: string[];
  periodo: { dal: string | null; al: string | null }; nomiFasi: string[]; contratto: Contratto | null; schede: SchedaSic[];
  tariffe: Tariffa[]; varianti: VarianteCostoDitta[]; onCambio: () => void;
}) {
  const tr = useT();
  const modificabile = !contratto || (contratto.stato === "bozza" && !contratto.firmato_il);
  // Dopo la firma conta il prezzo pattuito, non le voci: il previsto delle fasi si porta al contratto.
  const pattuito = contratto && !modificabile && Array.isArray(contratto.elenco_lavori) ? contrattoPerFase(contratto.elenco_lavori as RigaElencoLavori[], fasi) : null;
  // Il confronto è sulle sole fasi del contratto: le altre fasi della ditta non c'entrano.
  const previstoOra = assegnazioni.filter((a) => !!a.phase_id && !!pattuito?.perFase.has(a.phase_id))
    .reduce((t, a) => t + (Number(a.cost_preventivo) || 0) / (1 + (Number(a.vat_rate) || 0) / 100), 0);
  const fasiSenzaDitta = pattuito ? [...pattuito.perFase.keys()].filter((id) => !assegnazioni.some((a) => a.phase_id === id)) : [];
  const totalePattuito = pattuito ? [...pattuito.perFase.values()].reduce((t, v) => t + v, 0) : 0;
  // Con le voci affidate il previsto segue gli affidamenti (anche dopo una variante): niente «porta al contratto».
  const daAllineare = !daAffidamenti && !!pattuito && pattuito.perFase.size > 0 && Math.abs(totalePattuito - previstoOra) >= 1;
  const qcRiga = useQueryClient();
  const assegnaFasi = useAssegnaAlleFasi(orderId);
  const allinea = useMutation({
    mutationFn: async () => {
      let n = 0;
      for (const [faseId, importo] of pattuito!.perFase) {
        // Due righe della stessa ditta sulla stessa fase: il pattuito va sulla prima, le altre a 0, altrimenti conta doppio.
        const righe = assegnazioni.filter((x) => x.phase_id === faseId);
        for (const [k, a] of righe.entries()) {
          // «manuale»: il ricalcolo dalle voci non lo riporta indietro.
          const { data, error } = await db.from("order_external_teams")
            .update({ cost_preventivo: k === 0 ? conIva(importo, Number(a.vat_rate) || 0) : 0, costo_origine: "manuale" }).eq("id", a.id).select("id");
          if (error) throw error;
          if (!data?.length) throw new Error(tr("Non puoi modificare il costo previsto delle ditte."));
        }
        if (righe.length) n += 1;
      }
      return n;
    },
    onSuccess: (n) => { toast.success(tr(n === 1 ? "Previsto portato al contratto su {n} fase" : "Previsto portato al contratto su {n} fasi", { n })); onCambio(); void qcRiga.invalidateQueries({ queryKey: ["order_work_phases"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  // Un contratto già attivo ma non firmato: l'elenco dei lavori si può ancora rivedere, l'importo pattuito no.
  const senzaElenco = !!contratto && !modificabile && !contratto.firmato_il;
  const elencoSalvato = contratto && Array.isArray(contratto.elenco_lavori) ? (contratto.elenco_lavori as RigaElencoLavori[]) : [];
  // L'elenco si rivede prima di salvarlo (Dimora, 31/10/2026): null = finestra chiusa.
  const [mostraLavorazioni, setMostraLavorazioni] = useState(false);
  const [nuovoDaVoci, setNuovoDaVoci] = useState(false);
  const schedaDitta = schede[0];
  const [bozzaElenco, setBozzaElenco] = useState<RigaElencoLavori[] | null>(null);
  const [varianteAperta, setVarianteAperta] = useState(false);
  // Misure e SAL dalla commessa (11/11/2026): prima solo dalla scheda della ditta.
  const [misure, setMisure] = useState<{ id: string; order_id: string; numero_contratto: string | null; descrizione_lavori: string; importo_contrattuale: number; oneri_sicurezza: number; ritenuta_garanzia_pct: number; elenco_lavori?: unknown; stato?: string; firmato_il?: string | null; senza_documento?: boolean | null } | null>(null);
  const [verbale, setVerbale] = useState<SALSubappaltatore | null>(null);
  const apriMisure = useMutation({
    mutationFn: async () => {
      if (!contratto) return null;
      const { data, error } = await db.from("contratti_subappalto")
        .select("id, order_id, numero_contratto, descrizione_lavori, importo_contrattuale, oneri_sicurezza, ritenuta_garanzia_pct, elenco_lavori, stato, firmato_il, senza_documento")
        .eq("id", contratto.id).eq("company_id", companyId).single();
      if (error) throw error;
      return { ...data, importo_contrattuale: Number(data.importo_contrattuale) || 0, oneri_sicurezza: Number(data.oneri_sicurezza) || 0, ritenuta_garanzia_pct: Number(data.ritenuta_garanzia_pct) || 0 };
    },
    onSuccess: (c) => setMisure(c),
    onError: (e: Error) => toast.error(e.message || tr("Non riesco ad aprire misure e SAL.")),
  });
  const conQuoteNelContratto = !!contratto?.firmato_il && quote.some((a) => a.contratto_id === contratto.id);
  const apriElenco = () => setBozzaElenco((elencoSalvato.length ? elencoSalvato : elenco).map(conChiave));
  /** La scheda sicurezza per un contratto nuovo: se la ditta non ce l'ha, la si crea dalla scheda del campo. */
  // La scheda creata qui per un contratto nuovo: se poi il contratto non si salva va tolta, altrimenti
  // a ogni tentativo resta una scheda doppia della stessa ditta.
  const schedaCreata = { id: null as string | null };
  const schedaPerContratto = async (): Promise<string> => {
    if (schede[0]) return schede[0].id;
    const { data: campo, error } = await db.from("subappaltatori")
      .select("ragione_sociale, piva, indirizzo, email, telefono, responsabile").eq("id", ditta.subappaltatore_id).maybeSingle();
    if (error) throw error;
    const { data: nuova, error: errNuova } = await db.from("subappaltatori_sicurezza").insert({
      company_id: companyId, campo_subappaltatore_id: ditta.subappaltatore_id,
      ragione_sociale: campo?.ragione_sociale || ditta.name, piva: campo?.piva ?? null, indirizzo: campo?.indirizzo ?? null,
      email: campo?.email ?? null, telefono: campo?.telefono ?? null, responsabile: campo?.responsabile ?? null,
    }).select("id").single();
    if (errNuova) throw errNuova;
    schedaCreata.id = nuova.id as string;
    return nuova.id as string;
  };
  /** Numero proposto per un contratto nuovo: codice commessa e progressivo (es. O-0001/S02). Si cambia da «Modifica». */
  const numeroNuovoContratto = async (): Promise<string | null> => {
    const [{ data: ord }, { data: esistenti }] = await Promise.all([
      db.from("orders").select("order_code").eq("id", orderId).maybeSingle(),
      db.from("contratti_subappalto").select("numero_contratto").eq("order_id", orderId).eq("company_id", companyId),
    ]);
    // Il più alto già usato + 1, non quanti sono: dopo un contratto cancellato il conteggio ridava un numero esistente.
    const usati = ((esistenti ?? []) as Array<{ numero_contratto: string | null }>)
      .map((c) => Number(/\/S(\d+)$/.exec(c.numero_contratto ?? "")?.[1] ?? 0));
    return ord?.order_code ? `${ord.order_code}/S${String(Math.max(0, ...usati) + 1).padStart(2, "0")}` : null;
  };
  const salva = useMutation({
    mutationFn: async (righeScelte: RigaElencoLavori[]) => {
      if (!ditta.subappaltatore_id) throw new Error(tr("La ditta non è collegata a un subappaltatore: collegala dalla sua scheda."));
      const righe = elencoDaSalvare(righeScelte);
      if (!righe.length) throw new Error(tr("L'elenco è vuoto: aggiungi almeno un lavoro con quantità e descrizione."));
      const campi = {
        descrizione_lavori: `Lavorazioni delle fasi: ${nomiFasi.join(", ")}.`,
        importo_contrattuale: totaleElencoLavori(righe), elenco_lavori: righe,
        data_inizio: periodo.dal, data_fine_prevista: periodo.al,
      };
      // Con una base lavori già registrata (quadro) l'importo non si tocca: il database lo vieta, serve una variante.
      let baseRegistrata = false;
      if (contratto && !senzaElenco) {
        // Bloccato solo se la base lavori ha già misure o SAL (prima bastava la base: Dimora, contratto «Marin»).
        const [{ count: quadri }, { count: misure }, { count: salFatti }] = await Promise.all([
          db.from("subappalto_quadri_lavori").select("id", { count: "exact", head: true }).eq("contratto_id", contratto.id),
          db.from("subappalto_misure").select("id", { count: "exact", head: true }).eq("contratto_id", contratto.id).neq("stato", "annullata"),
          db.from("sal_subappaltatori").select("id", { count: "exact", head: true }).eq("contratto_id", contratto.id).neq("stato", "contestato").gt("importo_lordo", 0),
        ]);
        baseRegistrata = (quadri ?? 0) > 0 && ((misure ?? 0) > 0 || (salFatti ?? 0) > 0);
      }
      const soloElenco = senzaElenco || baseRegistrata;
      const q = contratto
        ? soloElenco
          ? db.from("contratti_subappalto").update(baseRegistrata ? { elenco_lavori: righe, data_inizio: periodo.dal, data_fine_prevista: periodo.al } : { elenco_lavori: righe }).eq("id", contratto.id).is("firmato_il", null)
          : db.from("contratti_subappalto").update(campi).eq("id", contratto.id).eq("stato", "bozza").is("firmato_il", null)
        : db.from("contratti_subappalto").insert({
            ...campi, company_id: companyId, subappaltatore_id: await schedaPerContratto(), order_id: orderId,
            numero_contratto: await numeroNuovoContratto(),
            stato: "bozza", ritenuta_garanzia_pct: 5, durata_garanzia_mesi: 12, oneri_sicurezza: 0, data_stipula: oggi(),
          });
      const { data: toccate, error } = await (contratto ? (q as { select: (c: string) => Promise<{ data: unknown[] | null; error: { message: string; code?: string } | null }> }).select("id") : q);
      if (error && schedaCreata.id) {
        await db.from("subappaltatori_sicurezza").delete().eq("id", schedaCreata.id).eq("company_id", companyId);
        schedaCreata.id = null;
      }
      // 23514 viene anche dal database che aggancia le voci affidate (quantità oltre la voce, ditta sbagliata): il suo messaggio dice già cosa non va.
      if (error) throw new Error(error.code === "23514" && /misure o SAL/.test(error.message) ? tr("Il contratto ha una base lavori registrata: l'importo si cambia con «Lavoro extra», da «Condizioni e firma».") : error.message);
      if (contratto && !(toccate as unknown[] | null)?.length) throw new Error(tr("Il contratto è cambiato nel frattempo (firmato o non più in bozza): ricarica la pagina e riprova."));
      return { baseRegistrata };
    },
    onSuccess: (esito) => {
      toast.success(!contratto ? tr("Contratto creato in bozza") : senzaElenco || esito?.baseRegistrata ? tr("Elenco dei lavori aggiornato (l'importo pattuito non cambia)") : tr("Contratto aggiornato con l'elenco dei lavori"));
      setBozzaElenco(null);
      onCambio();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const scarica = useMutation({
    mutationFn: async () => {
      if (!contratto) return;
      const [{ data: c, error }, { data: sub }, { data: az }, veste] = await Promise.all([
        db.from("contratti_subappalto").select("*, commessa:orders!contratti_subappalto_order_id_fkey(order_code, description, work_address, client_name, client_company)").eq("id", contratto.id).single(),
        // I dati della ditta dalla scheda sicurezza del contratto (P.IVA, PEC): quella del campo spesso non li ha.
        db.from("subappaltatori_sicurezza").select(COLONNE_SCHEDA_PDF).eq("id", contratto.subappaltatore_id).maybeSingle(),
        db.from("anagrafica_azienda").select("ragione_sociale, partita_iva, codice_fiscale, telefono, email, indirizzo_via, indirizzo_numero_civico, indirizzo_cap, indirizzo_comune, indirizzo_provincia").eq("company_id", companyId).maybeSingle(),
        vesteContratto(companyId),
      ]);
      if (error) throw error;
      // Lo standard dell'azienda per gli articoli, sotto i testi propri del contratto.
      const { data: modello } = await db.from("subappalto_modello_contratto").select("articoli").eq("company_id", companyId).maybeSingle();
      const [modelloArchivio, societari] = await Promise.all([
        modelloPredefinitoDellAzienda(db, companyId, "subappalto"), caricaDatiSocietari(db, companyId),
      ]);
      const indirizzo = az ? [[az.indirizzo_via, az.indirizzo_numero_civico].filter(Boolean).join(" "), [az.indirizzo_cap, az.indirizzo_comune, az.indirizzo_provincia ? `(${az.indirizzo_provincia})` : ""].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
      const dati: DatiContrattoSubappalto = {
        numero: c.numero_contratto, dataStipula: c.data_stipula,
        committente: { ragioneSociale: az?.ragione_sociale ?? "", partitaIva: az?.partita_iva ?? "", indirizzo, rappresentante: c.responsabile_impresa ?? "",
          codiceFiscale: az?.codice_fiscale ?? "", telefono: az?.telefono ?? "", email: az?.email ?? "" },
        subappaltatore: { ragioneSociale: sub?.ragione_sociale ?? ditta.name, partitaIva: sub?.piva ?? "", indirizzo: sub?.indirizzo ?? "", email: sub?.email ?? "", pec: sub?.pec ?? "",
          codiceFiscale: sub?.codice_fiscale ?? "", telefono: sub?.telefono ?? "", responsabile: sub?.responsabile ?? "" },
        ivaPct: Number(ditta.vat_rate) || 0, veste,
        commessa: { codice: c.commessa?.order_code ?? "", descrizione: c.commessa?.description ?? "", indirizzoCantiere: c.commessa?.work_address ?? "", cliente: c.commessa?.client_company || c.commessa?.client_name || "" },
        descrizioneLavori: c.descrizione_lavori, importo: Number(c.importo_contrattuale) || 0, oneriSicurezza: Number(c.oneri_sicurezza) || 0,
        ritenutaPct: Number(c.ritenuta_garanzia_pct) || 0, dataInizio: c.data_inizio, dataFinePrevista: c.data_fine_prevista,
        responsabileImpresa: c.responsabile_impresa, referenteSubappaltatore: c.referente_subappaltatore, obblighi: c.obblighi,
        modalitaPagamento: c.modalita_pagamento, penali: c.penali, garanzie: c.garanzie, durataGaranziaMesi: Number(c.durata_garanzia_mesi) || 12,
        note: c.note, elencoLavori: Array.isArray(c.elenco_lavori) ? c.elenco_lavori : [],
        articoliPersonalizzati: unisciArticoliPersonalizzati(modello?.articoli, c.articoli_personalizzati),
        valoriCampi: valoriCampiDelContratto(c),
        clausoleArchivio: clausoleArchivioDelContratto(c, modelloArchivio), societarie: righeSocietarie(societari),
      };
      const { generaPdfContrattoSubappalto } = await import("@/components/subappaltatori/ContrattoSubappaltoPDF");
      const blob = await generaPdfContrattoSubappalto(dati);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Contratto subappalto ${ditta.name} ${dati.commessa.codice}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    onError: (e: Error) => toast.error(tr("PDF non generato: {errore}", { errore: e.message })),
  });
  /** L'elenco dei lavori senza cifre, da lasciare in cantiere (Dimora Torino, 31/10/2026). */
  const scaricaCantiere = useMutation({
    mutationFn: async () => {
      const righe = (elencoSalvato.length ? elencoSalvato : elenco);
      if (!righe.length) throw new Error(tr("Non ci sono lavori da elencare."));
      const { generaPdfElencoCantiere } = await import("@/components/subappaltatori/ContrattoSubappaltoPDF");
      const [{ data: ord }, { data: az }] = await Promise.all([
        db.from("orders").select("order_code, work_address").eq("id", orderId).maybeSingle(),
        db.from("anagrafica_azienda").select("ragione_sociale").eq("company_id", companyId).maybeSingle(),
      ]);
      const blob = await generaPdfElencoCantiere({ committente: { ragioneSociale: az?.ragione_sociale ?? "", partitaIva: "", indirizzo: "", rappresentante: "" },
        subappaltatore: { ragioneSociale: ditta.name, partitaIva: "", indirizzo: "", email: "", pec: "" },
        commessa: { codice: ord?.order_code ?? "", descrizione: "", indirizzoCantiere: ord?.work_address ?? "", cliente: "" }, elencoLavori: righe,
        numero: null, dataStipula: null, descrizioneLavori: "", importo: 0, oneriSicurezza: 0, ritenutaPct: 0, dataInizio: null, dataFinePrevista: null,
        responsabileImpresa: null, referenteSubappaltatore: null, obblighi: null, modalitaPagamento: null, penali: null, garanzie: null, durataGaranziaMesi: 12, note: null });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Elenco lavori ${ditta.name}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    onError: (e: Error) => toast.error(tr("PDF non generato: {errore}", { errore: e.message })),
  });
  const righeInVista = elencoSalvato.length ? elencoSalvato : elenco;
  const totaleInVista = totaleElencoLavori(righeInVista);
  const diverso = contratto && elencoSalvato.length > 0
    && Math.abs(Number(contratto.importo_contrattuale) - totaleInVista) > 0.005;
  return (
    <li className="flex flex-wrap items-start gap-3 p-3">
      <div className="min-w-48 flex-1">
        <p className="text-sm font-medium">{ditta.name}</p>
        {(righeInVista.length > 0 || nomiFasi.length > 0) && <p className="text-xs text-muted-foreground">
          {elencoSalvato.length ? tr("Lavori a contratto") : daAffidamenti ? tr("Voci affidate") : nomiFasi.join(", ")} · {tr(righeInVista.length === 1 ? "{n} lavoro" : "{n} lavori", { n: righeInVista.length })} · {formatCurrency(totaleInVista)}
        </p>}
        {contratto && (
          <div className="mt-0.5 text-xs">
            <Badge variant="outline" className="mr-1 text-[11px]">{contratto.firmato_il ? tr("Firmato") : contratto.stato === "bozza" ? tr("Bozza") : contratto.stato}</Badge>
            {formatCurrency(Number(contratto.importo_contrattuale) || 0)}
            {diverso && <span className="ml-1 text-amber-800">· {tr("valore dell’elenco {importo}", { importo: formatCurrency(totaleInVista) })}</span>}
          </div>
        )}
        {contratto?.firmato_il && <p className="mt-0.5 text-xs text-muted-foreground">{tr("Contratto firmato: lavori e prezzi non si modificano più.")} {conQuoteNelContratto ? tr("Per cambiare quantità o voci usa «Lavori extra sulle voci».") : tr("Per cambiare l'importo usa «Lavoro extra» da «Condizioni e firma».")}</p>}
        {!ditta.subappaltatore_id && <p className="mt-0.5 text-xs text-amber-800">{tr("Collega la ditta a un subappaltatore per fare il contratto.")}</p>}
        {daAllineare && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800">
            {tr("Previsto sulle fasi {previsto}, contratto {contratto}.", { previsto: formatCurrency(previstoOra), contratto: formatCurrency(totalePattuito) })}
            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={allinea.isPending} onClick={() => allinea.mutate()}>{tr("Porta il previsto al contratto")}</Button>
          </p>
        )}
        {fasiSenzaDitta.length > 0 && (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800">
            {tr(fasiSenzaDitta.length === 1 ? "Una fase del contratto non ha questa ditta assegnata." : "{n} fasi del contratto non hanno questa ditta assegnata.", { n: fasiSenzaDitta.length })}
            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={assegnaFasi.isPending}
              onClick={() => assegnaFasi.mutate({ fasi: fasiSenzaDitta, squadre: [], persone: [], ditte: [ditta.id] }, { onSuccess: onCambio })}>{tr("Assegna alle fasi del contratto")}</Button>
          </p>
        )}
        {!!pattuito?.senzaFase && <p className="mt-0.5 text-xs text-muted-foreground">{tr("{importo} del contratto non stanno in nessuna fase della commessa.", { importo: formatCurrency(pattuito.senzaFase) })}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {(elencoSalvato.length > 0 || elenco.length > 0) && (
          <Button size="sm" variant="outline" onClick={() => setMostraLavorazioni(true)}>{tr("Lavorazioni affidate")}</Button>
        )}
        {(modificabile || senzaElenco) && (
          <Button size="sm" variant={contratto ? "outline" : "default"} disabled={!ditta.subappaltatore_id || salva.isPending} onClick={() => { if (!contratto && ditta.subappaltatore_id && (daAffidamenti || fasiIntere.length)) setNuovoDaVoci(true); else apriElenco(); }}
            title={senzaElenco ? tr("Rivedi l'elenco dei lavori allegato. L'importo pattuito non cambia.") : tr("Rivedi lavori, quantità e prezzi prima di salvare il contratto.")}>
            {salva.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileSignature className="mr-1 h-4 w-4" />}
            {!contratto ? tr("Offerta e contratto…") : tr("Lavori e prezzi…")}
          </Button>
        )}
        {conQuoteNelContratto && (
          <Button size="sm" variant="outline" onClick={() => setVarianteAperta(true)}>{tr("Lavori extra sulle voci")}</Button>
        )}
        {contratto?.firmato_il && (
          <Button size="sm" variant="outline" disabled={apriMisure.isPending} onClick={() => apriMisure.mutate()}
            title={tr("Lavori eseguiti, misure e SAL della ditta su questo contratto")}>
            {apriMisure.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{tr("Misure e SAL")}
          </Button>
        )}
        {contratto && (
          <Button size="sm" variant="outline" disabled={scarica.isPending} onClick={() => scarica.mutate()}>
            {scarica.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileText className="mr-1 h-4 w-4" />}PDF
          </Button>
        )}
        {elenco.length > 0 && (
          <Button size="sm" variant="outline" disabled={scaricaCantiere.isPending} onClick={() => scaricaCantiere.mutate()}
            title={tr("Lavori e quantità, senza prezzi: da lasciare in cantiere")}>
            {scaricaCantiere.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileText className="mr-1 h-4 w-4" />}{tr("Elenco cantiere")}
          </Button>
        )}
        {contratto && (
          <Button asChild size="sm" variant="ghost">
            {/* La scheda della sicurezza, quella del contratto: non la ditta del campo. */}
            <Link to={`/azienda/subappaltatori/${contratto.subappaltatore_id}?tab=contratto&contratto=${contratto.id}`}>{tr("Condizioni e firma")}</Link>
          </Button>
        )}
      </div>
      {misure && (
        <LavoriMisureSubDialog key={misure.id} companyId={companyId} contratto={misure} sezioneIniziale="misure"
          onClose={() => { setMisure(null); onCambio(); }}
          onApriVerbale={async (id) => {
            const { data, error } = await db.from("sal_subappaltatori").select("*").eq("id", id).eq("company_id", companyId).eq("contratto_id", misure.id).single();
            if (error || !data) throw Error(tr("SAL registrato ma non ancora consultabile: riprova la lettura"));
            setVerbale(data as SALSubappaltatore);
            setMisure(null);
          }} />
      )}
      {verbale && <VerbaleSalSubDialog key={verbale.id} companyId={companyId} sal={verbale} onClose={() => { setVerbale(null); onCambio(); }} />}
      {varianteAperta && contratto && (
        <VarianteVociDialog companyId={companyId} contrattoId={contratto.id} nomeDitta={ditta.name} importo={Number(contratto.importo_contrattuale) || 0}
          quote={quote} voci={vociCommessa} elencoContratto={contratto.elenco_lavori} onChiudi={() => setVarianteAperta(false)} onFatto={() => { setVarianteAperta(false); onCambio(); }} />
      )}
      {nuovoDaVoci && ditta.subappaltatore_id && <AffidaContrattoDaCommessa orderId={orderId} companyId={companyId}
        dittaFissa={{ id: ditta.subappaltatore_id, nome: ditta.name, schedaId: schedaDitta?.id, fasiIntere }}
        onChiudi={() => setNuovoDaVoci(false)} onContrattoSalvato={onCambio} />}
      {mostraLavorazioni && <LavorazioniAffidateDialog titolo={`${ditta.name}${contratto?.numero_contratto ? ` · ${contratto.numero_contratto}` : ""}`}
        righe={righeInVista} oneri={contratto ? Number(contratto.oneri_sicurezza) || 0 : undefined}
        importoPattuito={contratto ? Number(contratto.importo_contrattuale) : undefined} onClose={() => setMostraLavorazioni(false)}
        onPdf={contratto ? () => scarica.mutate() : undefined} pdfInCorso={scarica.isPending} />}
      {bozzaElenco && (
        <ElencoLavoriDialog
          titolo={`${contratto ? tr("Lavori e prezzi del contratto") : tr("Nuovo contratto")} · ${ditta.name}`}
          righe={bozzaElenco}
          onRighe={setBozzaElenco}
          dalleVoci={elenco}
          daAffidamenti={daAffidamenti}
          fasi={nomiFasi}
          tariffe={tariffe}
          dittaId={ditta.id}
          anagraficaId={ditta.subappaltatore_id}
          varianti={varianti}
          importoPattuito={senzaElenco ? Number(contratto?.importo_contrattuale) || 0 : null}
          salvando={salva.isPending}
          etichettaSalva={!contratto ? tr("Crea il contratto in bozza") : tr("Salva l'elenco")}
          onSalva={() => salva.mutate(bozzaElenco)}
          onChiudi={() => !salva.isPending && setBozzaElenco(null)}
        />
      )}
    </li>
  );
}

// Una chiave fissa per riga nella finestra: senza, togliere una riga o scrivere nella descrizione
// rimontava gli input. Non si salva: elencoDaSalvare tiene solo i campi del contratto.
const ORIGINE_PREZZO: Record<NonNullable<RigaElencoLavori["origine"]>, string> = {
  listino_ditta: "listino della ditta", costo_aziendale: "costo nostro, non della ditta", manuale: "a mano",
};

const chiavi = new WeakMap<RigaElencoLavori, string>();
let contaChiavi = 0;
const conChiave = (r: RigaElencoLavori): RigaElencoLavori => { const c = { ...r }; chiavi.set(c, `r${++contaChiavi}`); return c; };
const chiaveRiga = (r: RigaElencoLavori) => chiavi.get(r) ?? "";

/**
 * L'elenco dei lavori del contratto, da rivedere prima di salvarlo (Dimora Torino, 31/10/2026): parte dalle
 * voci delle fasi affidate alla ditta; si cambiano descrizioni, quantità e prezzi, si tolgono righe, se ne
 * aggiungono dal listino (col prezzo concordato con la ditta, se c'è, altrimenti il costo del listino) o a
 * mano. Le voci della commessa non cambiano: l'elenco è quello del contratto.
 */
export function ElencoLavoriDialog({ titolo, righe, onRighe, dalleVoci, fasi, tariffe, dittaId, anagraficaId = null, varianti, importoPattuito, salvando, etichettaSalva, onSalva, onChiudi, daAffidamenti = false }: {
  titolo: string; righe: RigaElencoLavori[]; onRighe: (r: RigaElencoLavori[]) => void; dalleVoci: RigaElencoLavori[];
  /** «dalleVoci» sono le voci affidate alla ditta (lotto 5). */
  daAffidamenti?: boolean;
  fasi: string[]; tariffe: Tariffa[]; dittaId: string; varianti: VarianteCostoDitta[];
  /** L'anagrafica della ditta: le sue voci proprie si propongono, quelle delle altre ditte no. */
  anagraficaId?: string | null;
  importoPattuito: number | null; salvando: boolean; etichettaSalva: string; onSalva: () => void; onChiudi: () => void;
}) {
  const tr = useT();
  const [cerca, setCerca] = useState("");
  const [faseNuova, setFaseNuova] = useState(fasi[0] ?? "Altri lavori");
  const [faseAttiva, setFaseAttiva] = useState("");
  const trovate = cerca.trim().length < 2 ? [] : vociListinoPerDitta(tariffe, { squadraId: dittaId, anagraficaId })
    .filter((t) => `${t.codice ?? ""} ${t.nome}`.toLowerCase().includes(cerca.trim().toLowerCase())).slice(0, 8);
  const cambia = (i: number, patch: Partial<RigaElencoLavori>) =>
    onRighe(righe.map((r, j) => {
      if (j !== i) return r;
      // Un prezzo cambiato qui non è più quello proposto: diventa «a mano» (lo stesso fa il database).
      const origine = patch.prezzo != null && r.origine && Number(patch.prezzo) !== Number(r.prezzo) ? "manuale" as const : r.origine;
      const nuova = rigaElencoRicalcolata({ ...r, ...patch, origine });
      chiavi.set(nuova, chiaveRiga(r));
      return nuova;
    }));
  // «1.234,5» all'italiana; «14.5» col punto resta 14,5 (non 145); «1.500» col solo punto delle migliaia è 1500.
  const numero = (v: string) => {
    const t = v.trim().replace(/\s|€/g, "");
    const senzaMigliaia = !t.includes(",") && /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
    return Math.max(0, Number(senzaMigliaia.includes(",") ? senzaMigliaia.replace(/\./g, "").replace(",", ".") : senzaMigliaia) || 0);
  };
  const aggiungiDalListino = (t: Tariffa) => {
    const { prezzo } = prezzoListinoPerDitta(t, dittaId, varianti);
    onRighe([...righe, conChiave(rigaElencoRicalcolata({ fase: faseNuova, descrizione: t.nome, unita: t.unita, quantita: 1, prezzo, importo: 0, codice: t.codice }))]);
    setCerca("");
  };
  const totale = totaleElencoLavori(elencoDaSalvare(righe));
  // Una voce misurata a 0 € entra nel contratto gratis: lo si dice prima di salvare. Le sottofasi «a corpo» a 0 sono comprese.
  const senzaPrezzo = righe.filter((x) => !x.affidamento_id && Number(x.quantita) > 0 && !(Number(x.prezzo) > 0) && !/corpo/i.test(x.unita ?? "")).length;
  // Una voce affidata senza prezzo non entra nel contratto (domanda 2 del piano, approvata il 10/11/2026): si scrive il prezzo o si toglie la riga.
  const affidateSenzaPrezzo = righe.filter((x) => x.affidamento_id && Number(x.quantita) > 0 && !(Number(x.prezzo) > 0)).length;
  const fasiScelta = [...new Set([...fasi, ...righe.map((r) => r.fase), "Altri lavori"])];
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription>
            {tr("Lavori, quantità e prezzi che la ditta accetta: aprono il contratto, senza IVA. Le voci della commessa non cambiano.")}
          </DialogDescription>
        </DialogHeader>
        {affidateSenzaPrezzo > 0 && <p role="alert" className="rounded-md bg-red-50 px-2 py-1 text-xs text-red-900">{tr(affidateSenzaPrezzo === 1 ? "Una voce affidata è senza prezzo: la ditta non ce l'ha a listino. Scrivi il prezzo concordato, o togli la riga, per salvare il contratto." : "{n} voci affidate sono senza prezzo: la ditta non ce l'ha a listino. Scrivi il prezzo concordato, o togli la riga, per salvare il contratto.", { n: affidateSenzaPrezzo })}</p>}
        {senzaPrezzo > 0 && <p role="status" className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">{tr(senzaPrezzo === 1 ? "Una riga è senza prezzo: nel contratto varrebbero 0 €. Scrivi il prezzo qui sotto." : "{n} righe sono senza prezzo: nel contratto varrebbero 0 €. Scrivi il prezzo qui sotto.", { n: senzaPrezzo })}</p>}
        <MacrofasiSubappalto attiva={faseAttiva}
          onSeleziona={fase => { setFaseAttiva(fase); if (fase) setFaseNuova(fase); }}
          fasi={fasiScelta.map(fase => ({ id: fase, nome: fase, voci: righe.filter(riga => riga.fase === fase).length }))}>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="w-40 px-2 py-1.5 text-left font-medium">{tr("Lavorazione")}</th>
                <th className="px-1 py-1.5 text-left font-medium">{tr("Descrizione")}</th>
                <th className="w-14 px-1 py-1.5 text-left font-medium">{tr("U.M.")}</th>
                <th className="w-24 px-1 py-1.5 text-right font-medium">{tr("Quantità")}</th>
                <th className="w-28 px-1 py-1.5 text-right font-medium">{tr("Prezzo €")}</th>
                <th className="w-28 px-2 py-1.5 text-right font-medium">{tr("Importo")}</th>
                {daAffidamenti && <th className="w-36 px-1 py-1.5 text-left font-medium">{tr("Voce affidata")}</th>}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {righe.map((r, i) => (!faseAttiva || r.fase === faseAttiva) && (
                // Una riga per lavoro (11/11/2026): lavorazione, descrizione, U.M., quantità, prezzo, importo. Da dove
                // viene la voce sta in una riga sottile sotto la descrizione, solo per le voci affidate.
                <tr key={chiaveRiga(r)} className="border-t align-middle">
                  <td className="px-2 py-1">
                    <OfficeSelect
                      label={tr("Lavorazione della riga {n}", { n: i + 1 })}
                      value={r.fase}
                      onValueChange={(v) => cambia(i, { fase: v, fase_id: null, sottofase_id: null })}
                      className="h-8 w-40 rounded-lg px-2 text-xs text-muted-foreground"
                      options={fasiScelta.map((f) => ({ value: f, label: f }))}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={tr("Descrizione della riga {n}", { n: i + 1 })} value={r.descrizione} onChange={(e) => cambia(i, { descrizione: e.target.value })} className="h-8"
                      title={r.affidamento_id ? `${tr("Voce affidata")}${r.comprende ? ` · ${testoComprende(r.comprende)}` : ""}${r.origine ? ` · ${tr("prezzo: {origine}", { origine: tr(ORIGINE_PREZZO[r.origine]) })}` : ""}` : undefined} />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={tr("Unità della riga {n}", { n: i + 1 })} value={r.unita ?? ""} onChange={(e) => cambia(i, { unita: e.target.value || null })} className="h-8" />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={tr("Quantità della riga {n}", { n: i + 1 })} inputMode="decimal" defaultValue={String(r.quantita).replace(".", ",")}
                      onBlur={(e) => cambia(i, { quantita: numero(e.target.value) })} className="h-8 text-right tabular-nums" />
                  </td>
                  <td className="px-1 py-1">
                    <Input aria-label={tr("Prezzo della riga {n}", { n: i + 1 })}
                      title={r.origine ? tr("Prezzo: {origine}", { origine: tr(ORIGINE_PREZZO[r.origine]) }) : undefined} inputMode="decimal" defaultValue={String(r.prezzo).replace(".", ",")}
                      onBlur={(e) => cambia(i, { prezzo: numero(e.target.value) })}
                      className={cn("h-8 text-right tabular-nums", r.origine === "costo_aziendale" && "border-amber-400 bg-amber-50")} />
                  </td>
                  <td className="whitespace-nowrap px-2 text-right tabular-nums">{formatCurrency(r.importo)}</td>
                  {daAffidamenti && (
                    <td className="px-1 text-[11px] leading-tight text-muted-foreground">
                      {r.affidamento_id ? <>
                        {r.comprende ? testoComprende(r.comprende) : tr("affidata")}
                        {r.origine && <> · {tr("prezzo:")} <span className={r.origine === "costo_aziendale" ? "text-amber-800" : undefined}>{tr(ORIGINE_PREZZO[r.origine])}</span></>}
                      </> : tr("a mano, fuori dalle voci")}
                    </td>
                  )}
                  <td className="text-right">
                    <button type="button" aria-label={tr("Togli {nome}", { nome: r.descrizione || tr("la riga {n}", { n: i + 1 }) })} className="p-1 text-muted-foreground hover:text-destructive"
                      onClick={() => onRighe(righe.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {!righe.some(riga => !faseAttiva || riga.fase === faseAttiva) && (
                <tr><td colSpan={daAffidamenti ? 8 : 7} className="px-2 py-4 text-center text-sm text-muted-foreground">{tr("Nessun lavoro: aggiungili dal listino o a mano.")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted-foreground">{tr("Aggiungi a")}
            <OfficeSelect
              label={tr("Lavorazione delle righe nuove")}
              value={faseNuova}
              onValueChange={fase => { setFaseNuova(fase); if (faseAttiva) setFaseAttiva(fase); }}
              className="ml-1 inline-flex h-9 w-auto min-w-[10rem] text-foreground"
              options={fasiScelta.map((f) => ({ value: f, label: f }))}
            />
          </label>
          <div className="relative min-w-[16rem] flex-1">
            <Input aria-label={tr("Cerca nel listino per il contratto")} placeholder={tr("Cerca nel listino (nome o codice)")} value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-9" />
            {trovate.length > 0 && (
              <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-popover text-sm shadow" aria-label="Voci trovate nel listino">
                {trovate.map((t) => {
                  const p = prezzoListinoPerDitta(t, dittaId, varianti);
                  return (
                    <li key={t.id}>
                      <button type="button" className="flex w-full justify-between gap-2 px-2 py-1.5 text-left hover:bg-muted" onClick={() => aggiungiDalListino(t)}>
                        <span className="min-w-0 truncate">{t.codice ? `${t.codice} · ` : ""}{t.nome}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{formatCurrency(p.prezzo)}/{t.unita}{p.concordato ? ` · ${tr("concordato")}` : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => onRighe([...righe, conChiave({ fase: faseNuova, descrizione: "", unita: "a corpo", quantita: 1, prezzo: 0, importo: 0 })])}>
            <Plus className="mr-1 h-4 w-4" />{tr("Riga a mano")}
          </Button>
          <Button type="button" size="sm" variant="outline" title={tr("Una voce sola per tutta la fase scelta, a corpo: scrivi solo l'importo")}
            onClick={() => onRighe([...righe, conChiave({ fase: faseNuova, descrizione: `${faseNuova}: lavori a corpo`, unita: "a corpo", quantita: 1, prezzo: 0, importo: 0 })])}>
            <Plus className="mr-1 h-4 w-4" />{tr("Computo a corpo")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onRighe(dalleVoci.map(conChiave))}
            title={daAffidamenti
              ? tr("Rimette le voci affidate alla ditta in «Chi fa cosa», con le loro quantità e i loro prezzi. Le modifiche fatte qui si perdono.")
              : tr("Rimette le voci delle fasi affidate alla ditta, coi prezzi del listino. Le modifiche fatte qui si perdono.")}>
            {daAffidamenti ? tr("Riprendi le voci affidate") : tr("Riprendi le voci delle fasi")}
          </Button>
        </div>
        </MacrofasiSubappalto>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <p className="text-sm">
            {tr("Totale lavori")} <strong className="tabular-nums">{formatCurrency(totale)}</strong> {tr("senza IVA")}
            {importoPattuito != null && Math.abs(importoPattuito - totale) > 0.005 && (
              <span className="ml-2 text-xs text-amber-800">· {tr("l'importo pattuito resta {importo} (contratto già attivo)", { importo: formatCurrency(importoPattuito) })}</span>
            )}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={salvando} onClick={onChiudi}>{tr("Annulla")}</Button>
            <Button disabled={salvando || !elencoDaSalvare(righe).length || affidateSenzaPrezzo > 0} onClick={onSalva}>
              {salvando && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{etichettaSalva}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

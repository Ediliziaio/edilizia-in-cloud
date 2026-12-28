import { useSezioniSpente } from "@/hooks/useSezioni";
import { tipiDaCercare } from "@/lib/planimetrie/prezziProposti";
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { idComputoValido, percorsoComputoNativo } from "@/lib/computo/percorsiComputo";
import { CollegamentiComputoNativo } from "@/components/computo/CollegamentiComputoNativo";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import ComputoNativoEditor from "@/components/computo/ComputoNativoEditor";
import { AvvisoComputoVinto } from "@/components/computo/AvvisoComputoVinto";
import ComputoCloudEditor from "@/components/computo/ComputoCloudEditor";
import { ComputoDaVarianteDialog } from "@/components/computo/ComputoDaVarianteDialog";
import { computoCloudAttivo, ultimoComputoCollegato } from "@/lib/computo/cloudComputo";
import { chiaveBozzaComputo, type BozzaComputo } from "@/lib/computo/editorNativo";
import { consentiPreventivoConversazionale } from "@/lib/preventivi/quoteRollout";
import { conCondizioniDellArchivio, useModelloComputo } from "@/lib/computo/modelloComputo";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import { puoRiscrivereLeCondizioni } from "@/lib/preventivi/condizioniDelPreventivo";
import { usePermissions } from "@/hooks/usePermissions";
import { completaBozzaDaFonte, contestoComputoDaPianta } from "@/lib/planimetrie/contestoComputo";
import { leggiContestoNuovoComputo } from "@/lib/computo/contestoNuovoComputo";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import type { OrigineComputoPianta } from "@/lib/computo/computoDallaPianta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function ComputoPreventivo() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [nuovoId] = useState(() => crypto.randomUUID());
  const [daPlanimetria, setDaPlanimetria] = useState(false);
  // Il modello del computo dell'azienda (Impostazioni → Modelli preventivi): se non risponde si parte senza.
  const modello = useModelloComputo(effectiveCompany?.id);
  // Le condizioni vengono da «Contratti e condizioni» (07/11/2026): un computo nuovo parte da quelle.
  const archivio = useCondizioniArchivio();
  const permessi = usePermissions();
  const { isAdmin, onlyAssigned, canViewOrders, canViewPreventivi, canViewCustomers, canViewMarketingContacts } = permessi;
  const companyId = effectiveCompany?.id;
  const completaDatiPianta = useCallback((bozza: BozzaComputo) => companyId
    ? completaBozzaDaFonte(companyId, bozza, { isAdmin, onlyAssigned, canViewOrders, canViewPreventivi, canViewCustomers, canViewMarketingContacts })
    : Promise.resolve(bozza), [companyId, isAdmin, onlyAssigned, canViewOrders, canViewPreventivi, canViewCustomers, canViewMarketingContacts]);
  const analisiCosti = useFeatureAccess("preventivi_analisi_costi");
  const contestoCrm = [params.get("customer_id"), params.get("contact_id"), params.get("opportunity_id")].join("|");
  const conContesto = contestoCrm !== "||";
  const prefill = useQuery({
    queryKey: ["computo-contesto-crm", effectiveCompany?.id, user?.id, contestoCrm, permessi.isAdmin, permessi.canViewMarketingContacts, permessi.canViewCustomers, permessi.canViewOrders, permessi.canViewMarketingOpportunities, permessi.onlyAssigned],
    enabled: conContesto && !!effectiveCompany?.id && !permessi.isLoading,
    queryFn: () => leggiContestoNuovoComputo(effectiveCompany!.id, params, permessi),
    retry: false,
  });
  const piantaId = params.get("pianta");
  const livelloId = params.get("livello");
  const propostaId = params.get("proposta");
  const daPianta = Boolean(piantaId && !params.has("esistente"));
  const { spenta } = useSezioniSpente();
  const puoCollegarePianta = permessi.canViewRenderAi && permessi.canEditPreventivi && !permessi.solaLettura;
  const prefillPianta = useQuery({
    queryKey: ["computo-nuovo-da-pianta", effectiveCompany?.id, user?.id, piantaId, livelloId, propostaId, permessi.canViewOrders, permessi.canViewCustomers, permessi.canViewMarketingContacts, permessi.canViewPreventivi, permessi.onlyAssigned, permessi.isAdmin],
    enabled: daPianta && !!effectiveCompany?.id && !permessi.isLoading && puoCollegarePianta,
    retry: false,
    queryFn: async () => {
      if (!piantaId || !idComputoValido(piantaId) || !livelloId || livelloId.length > 250 || (propostaId !== null && (!propostaId || propostaId.length > 250))) {
        throw new Error("Scegli il piano dalla scheda della planimetria.");
      }
      const [{ caricaPlanimetria }, { idComputoDallaPianta, misureDalProgetto, righeOpere, vociInizialiDaPianta }, { esigiVerificaDocumento }, { caricaFontiPrezzi }] = await Promise.all([
        import("@/lib/planimetrie/archivio"), import("@/lib/computo/computoDallaPianta"), import("../../../../shared/planimetrie/verificaDocumento"),
        import("@/lib/planimetrie/fontiPrezzi"),
      ]);
      const collegamento = { id: piantaId, livelloId, propostaId };
      const idComputo = await ultimoComputoCollegato(effectiveCompany!.id, collegamento) ?? await idComputoDallaPianta(collegamento);
      try {
        const { riga, versione } = await caricaPlanimetria(piantaId);
        if (riga.company_id !== effectiveCompany?.id) throw new Error("Planimetria non disponibile per l’azienda selezionata.");
        esigiVerificaDocumento(versione.documento, "computo");
        const piantaOrigine: OrigineComputoPianta = {
          ...collegamento, titolo: riga.titolo.slice(0, 160), versione: versione.numero,
        };
        // Le voci nascono quotate come nello studio della variante, per chi vede gli importi.
        const opere = propostaId ? righeOpere(versione.documento, livelloId, propostaId) : undefined;
        const fonti = opere && permessi.canViewPreventivi
          ? await caricaFontiPrezzi(effectiveCompany!.id, tipiDaCercare(opere)) : null;
        const proposte = propostaId ? vociInizialiDaPianta(misureDalProgetto(versione.documento, piantaOrigine, fonti, opere), versione.numero) : [];
        if (proposte.length > 5000) throw new Error("Apri un piano con un massimo di 5.000 lavorazioni per computo.");
        const contesto = await contestoComputoDaPianta(effectiveCompany.id, riga, versione.documento, permessi);
        return { idComputo, bozza: { ...contesto, contestoPiantaAcquisito: true as const, piantaOrigine, titolo: `Lavori — ${riga.titolo}`.slice(0, 160),
          voci: proposte } };
      } catch (e) {
        return { idComputo, errorePianta: e instanceof Error ? e.message : "Non riesco a leggere le misure della planimetria." };
      }
    },
  });
  const richiesto = params.get("bozza");
  const soloEsistente = params.get("esistente") === "1";
  const cloudAttivo = computoCloudAttivo(effectiveCompany?.id);
  const fase = /^[1-5]$/.test(params.get("fase") ?? "") ? Number(params.get("fase")) - 1 : 0;
  const idValido = richiesto && idComputoValido(richiesto) ? richiesto : null;
  const id = prefillPianta.data?.idComputo ?? idValido ?? nuovoId;
  const attesaPianta = daPianta && (permessi.isLoading || (puoCollegarePianta && prefillPianta.isPending));
  useEffect(() => {
    if (soloEsistente || attesaPianta) return;
    if (richiesto === id) return;
    const next = new URLSearchParams(params); next.set("bozza", id); setParams(next, { replace: true });
  }, [id, richiesto, params, setParams, soloEsistente, attesaPianta]);
  if (!effectiveCompany || !user) return <p role="alert">{t("Seleziona un’azienda per aprire il preventivo.")}</p>;
  if (soloEsistente && (!idValido || !cloudAttivo)) return <p role="alert" className="p-6">{t("Il computo richiesto non è disponibile in questa azienda. Torna al preventivo per verificare il collegamento.")}</p>;
  if (!import.meta.env.DEV && !cloudAttivo) return <div className="space-y-3 p-6"><p role="alert">{t("Azienda non riconosciuta: ricarica la pagina.")}</p><button className="underline" onClick={() => { void navigate("/azienda/marketing/preventivi"); }}>{t("Torna ai Preventivi")}</button></div>;
  if (attesaPianta && !idValido) return <p role="status" className="p-6 text-sm text-muted-foreground">{t("Leggo le misure della planimetria…")}</p>;
  const configurazioneInCaricamento = modello.isLoading || archivio.inCaricamento || attesaPianta || (conContesto && (!!permessi.isLoading || prefill.isPending));
  if (!cloudAttivo && configurazioneInCaricamento) return <p role="status" className="p-6 text-sm text-muted-foreground">{t("Apro il preventivo…")}</p>;
  const key = chiaveBozzaComputo(effectiveCompany.id, user.id, `preventivo:${id}`);
  const puoUsarePlanimetria = !permessi.isLoading && !permessi.solaLettura && permessi.canViewRenderAi && !spenta("planimetrie") &&
    permessi.canEditPreventivi && computoCloudAttivo(effectiveCompany.id);
  const dettagli = [effectiveCompany.legal_address, effectiveCompany.legal_city,
    effectiveCompany.vat_number && `P.IVA ${effectiveCompany.vat_number}`, effectiveCompany.email, effectiveCompany.phone].filter(Boolean).join(" | ");
  const editorProps = { storageKey: key, consentiListini: true,
    consentiRiuso: permessi.canViewPreventivi && permessi.canEditPreventivi && !permessi.solaLettura,
    ai: consentiPreventivoConversazionale(effectiveCompany.id) ? { companyId: effectiveCompany.id, draftId: id } : undefined, azienda: effectiveCompany.business_name || effectiveCompany.name,
    dettagliAzienda: dettagli, colore: effectiveCompany.brand_primary_color ?? undefined, coloreSecondario: effectiveCompany.brand_secondary_color ?? undefined, fase,
    datiAzienda: { partitaIva: effectiveCompany.vat_number, indirizzo: [effectiveCompany.legal_address, effectiveCompany.legal_city].filter(Boolean).join(", "), email: effectiveCompany.email, telefono: effectiveCompany.phone },
    modello: modello.data?.modello ? conCondizioniDellArchivio(modello.data.modello, archivio.modelli) : undefined,
    datiIniziali: prefillPianta.data ? { ...prefill.data, ...prefillPianta.data.bozza } : prefill.data,
    puoAggiornarePianta: puoCollegarePianta,
    logoUrl: effectiveCompany.logo_url,
    vediMargini: permessi.canViewCosts && permessi.canViewMargins,
    analisiCosti: analisiCosti.accessLevel === "enabled" && permessi.canViewCosts && permessi.canViewMargins
      ? { draftId: id, modifica: permessi.canEditPreventivi && !permessi.solaLettura } : undefined,
    puoRiscrivereCondizioni: puoRiscrivereLeCondizioni(permessi),
    onComputoDaPlanimetria: puoUsarePlanimetria ? () => setDaPlanimetria(true) : undefined,
    // La firma online passa per il gestionale: c'è dove il computo si salva lì.
    firmaOnline: cloudAttivo ? { companyId: effectiveCompany.id, draftId: id, userId: user.id,
      onApriCommessa: (quoteId: string) => { void navigate(`/azienda/ordini/nuovo?quote_id=${quoteId}`); } } : undefined,
    onFaseChange: (n: number) => { const next = new URLSearchParams(params); next.set("fase", String(n + 1)); setParams(next); },
    onBack: () => { void navigate("/azienda/marketing/preventivi"); },
    azioniCollegate: <CollegamentiComputoNativo companyId={effectiveCompany.id} draftId={id} /> };
  return <div className={`mx-auto w-full min-w-0 ${fase === 2 ? "max-w-none" : "max-w-[1440px]"} space-y-2 md:flex md:h-full md:min-h-full md:flex-col`}>
    {prefill.error && <p role="alert" className="rounded-lg border border-orange-200 bg-orange-50 text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200 p-3 text-sm">{t("{message} Puoi selezionare il destinatario nel passo Dati.", { message: String(prefill.error.message ?? "") })}</p>}
    {daPianta && !attesaPianta && (!puoCollegarePianta || prefillPianta.error || prefillPianta.data?.errorePianta) &&
      <p role="alert" className="rounded-lg border border-orange-200 bg-orange-50 text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200 p-3 text-sm">{prefillPianta.error?.message ?? prefillPianta.data?.errorePianta ?? t("Il collegamento richiede l’accesso alle planimetrie e la modifica dei preventivi.")}</p>}
    {cloudAttivo ? (
      <ComputoCloudEditor key={key} {...editorProps} companyId={effectiveCompany.id} draftId={id}
        completaDatiPianta={puoUsarePlanimetria ? completaDatiPianta : undefined} soloEsistente={soloEsistente} configurazioneInCaricamento={configurazioneInCaricamento}>
        <AvvisoComputoVinto companyId={effectiveCompany.id} draftId={id} />
      </ComputoCloudEditor>
    ) : <ComputoNativoEditor key={key} {...editorProps} companyId={effectiveCompany.id} />}
    {daPlanimetria && puoUsarePlanimetria && <ComputoDaVarianteDialog companyId={effectiveCompany.id} userId={user.id}
      onChiudi={()=>setDaPlanimetria(false)} onApri={bozzaId=>{
        setDaPlanimetria(false);
        void navigate(`${percorsoComputoNativo(bozzaId)}&fase=3`);
      }} />}
  </div>;
}

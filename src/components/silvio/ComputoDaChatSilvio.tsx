import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import ComputoSilvioAi from "@/components/computo/ComputoSilvioAi";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { bozzaVuota, chiaveBozzaComputo, vociPerAnteprima, type BozzaComputo, type VoceEditor } from "@/lib/computo/editorNativo";
import { improntaComputo, leggiComputoCloud, salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { progressionePubblica } from "@/lib/preventivi/progressioneVoce";
import { nomePreventivoDaRichiesta, leggiSessioneComputo, memorizzaComputoPendente, type SessioneComputoChat } from "@/lib/silvio/computoDaChat";
import { percorsoComputoNativo } from "@/lib/computo/percorsiComputo";

const pubblica = (b: BozzaComputo): BozzaComputo => ({ ...b, voci: b.voci.map(v => ({ ...v, costo: "",
  ...(v.progressione_dati ? { progressione_dati: progressionePubblica(v.progressione_dati) } : {}) })) });
const conflitto = () => new Error("Il preventivo è cambiato nell’editor. Apri la versione salvata e riprendi da quella prima di aggiornare dalla chat.");

/** Un solo documento per conversazione, con revisione CAS. La chat resta aperta
 * dopo il salvataggio; il collegamento all’editor è sempre una scelta esplicita. */
export default function ComputoDaChatSilvio({ companyId, userId, draftId, sourceId = null, initialInput,
  initialMessages = [], autoStart = false, initialFile, initialFiles, open = true, chiediChiusura, onClose, onCreated }: {
  companyId: string; userId: string; draftId?: string; sourceId?: string | null;
  initialInput: string; initialMessages?: Array<{ role: "user" | "assistant"; text: string }>; autoStart?: boolean;
  initialFile?: File; initialFiles?: File[]; open?: boolean; chiediChiusura?: boolean | number;
  onClose: () => void; onCreated: (id: string, titolo?: string) => void;
}) {
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const qc = useQueryClient();
  const [id] = useState(() => draftId ?? crypto.randomUUID());
  const [baseline, setBaseline] = useState<BozzaComputo | null>(null);
  const [errore, setErrore] = useState("");
  const [salvato, setSalvato] = useState(false);
  const [esisteNativo, setEsisteNativo] = useState(false);
  const [lettura, setLettura] = useState(0);
  const lock = useRef(false);
  const montato = useRef(true);
  const revision = useRef(0);
  const ultimoHash = useRef<string | null>(null);
  const tentativo = useRef<SessioneComputoChat | null>(null);
  const intestazione = useRef<BozzaComputo | null>(null);
  const puo = !permessi.isLoading && permessi.canViewPreventivi && permessi.canEditPreventivi && !permessi.solaLettura;
  const identita = useRef({ companyId: effectiveCompany?.id, userId: user?.id, puo, costi: permessi.canViewCosts });
  useLayoutEffect(() => { identita.current = { companyId: effectiveCompany?.id, userId: user?.id, puo, costi: permessi.canViewCosts }; }, [effectiveCompany?.id, user?.id, puo, permessi.canViewCosts]);
  useEffect(() => { montato.current = true; return () => { montato.current = false; }; }, []);
  useEffect(() => {
    if (open && chiediChiusura && (!baseline || errore) && !lock.current) onClose();
  }, [open, chiediChiusura, baseline, errore, onClose]);
  const validaIdentita = () => {
    const attuale = identita.current;
    if (!montato.current || attuale.companyId !== companyId || attuale.userId !== userId || !attuale.puo) {
      throw new Error("Account, azienda o permessi cambiati. Riapri la creazione del computo nell’azienda corretta.");
    }
  };
  useEffect(() => {
    let attivo = true;
    void (async () => {
      validaIdentita();
      const esistente = await leggiComputoCloud(companyId, id, { includiCosti: identita.current.costi });
      if (!attivo) return;
      validaIdentita();
      setEsisteNativo(!!esistente);
      const pointer = leggiSessioneComputo(companyId, userId, sourceId);
      if (esistente) {
        const hash = await improntaComputo(pubblica(esistente.bozza));
        if (!attivo) return;
        validaIdentita();
        if (pointer?.id === id && (pointer.revision !== esistente.revision || (pointer.hash && pointer.hash !== hash))) {
          if (!(pointer.pending && pointer.revision + 1 === esistente.revision && pointer.hash === hash)) throw conflitto();
        }
        revision.current = esistente.revision;
        ultimoHash.current = hash;
        intestazione.current = esistente.bozza;
        setBaseline(esistente.bozza);
        setSalvato(true);
        memorizzaComputoPendente(companyId, userId, sourceId, { id, revision: esistente.revision, hash });
      } else {
        if (pointer?.id === id && pointer.revision > 0) throw conflitto();
        const nome = nomePreventivoDaRichiesta(initialInput);
        const vuota = { ...bozzaVuota(), titolo: nome === "Nuovo preventivo" ? "Preventivo in composizione" : nome };
        intestazione.current = vuota;
        setBaseline(vuota);
      }
    })().catch(e => { if (attivo) setErrore(e instanceof Error ? e.message : "Non riesco ad aprire il computo. Riprova."); });
    return () => { attivo = false; };
    // La baseline è caricata una volta per questa identità/documento; i cambi successivi sono guardati prima di ogni scrittura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, userId, sourceId, id, lettura]);

  const confermaSalvataggio = async (versione: number, hash: string, bozza: BozzaComputo) => {
    validaIdentita();
    revision.current = versione; ultimoHash.current = hash; tentativo.current = null; intestazione.current = bozza;
    memorizzaComputoPendente(companyId, userId, sourceId, { id, revision: versione, hash });
    setSalvato(true);
    setEsisteNativo(true);
    await qc.invalidateQueries({ queryKey: ["unified-prev-computi", companyId, userId] });
    await qc.invalidateQueries({ queryKey: ["computo-cloud", companyId, id] });
    validaIdentita(); onCreated(id, bozza.titolo);
  };
  const applica = async (voci: VoceEditor[], titolo?: string) => {
    validaIdentita();
    if (!baseline || !intestazione.current || errore) throw new Error(errore || "Attendi il caricamento del preventivo.");
    if (lock.current) throw new Error("Il salvataggio del computo è già in corso.");
    if (!voci.length || !voci.some(v => v.descrizione.trim())) throw new Error("Aggiungi almeno una lavorazione prima di creare il computo.");
    lock.current = true;
    try {
      const esistente = await leggiComputoCloud(companyId, id, { includiCosti: identita.current.costi });
      validaIdentita();
      const hashAttuale = esistente ? await improntaComputo(pubblica(esistente.bozza)) : null;
      validaIdentita();
      if (esistente && tentativo.current && esistente.revision === tentativo.current.revision + 1 && hashAttuale === tentativo.current.hash) {
        await confermaSalvataggio(esistente.revision, hashAttuale!, esistente.bozza);
        const proposta = { ...esistente.bozza, titolo: titolo?.trim() || esistente.bozza.titolo, voci };
        const prossimoHash = await improntaComputo(pubblica(proposta));
        validaIdentita();
        if (prossimoHash === hashAttuale) return;
      }
      if (esistente ? esistente.revision !== revision.current || hashAttuale !== ultimoHash.current : revision.current !== 0) throw conflitto();
      const header = esistente?.bozza ?? intestazione.current;
      const proposta = { ...header, titolo: titolo?.trim() || header.titolo, voci };
      const dopo = identita.current.costi ? proposta : pubblica(proposta);
      const hash = await improntaComputo(pubblica(dopo));
      validaIdentita();
      tentativo.current = { id, revision: revision.current, hash, pending: true };
      memorizzaComputoPendente(companyId, userId, sourceId, tentativo.current);
      const result = await salvaComputoCloud(companyId, id, chiaveBozzaComputo(companyId, userId, `preventivo:${id}`), dopo, revision.current);
      validaIdentita();
      await confermaSalvataggio(result.revision, hash, result.bozza);
    } finally { lock.current = false; }
  };
  const renderPdf = useCallback(async (proposta?: { voci: VoceEditor[] }) => {
    if (!baseline) throw new Error("Attendi il caricamento del preventivo.");
    const { generaDocumentoComputo } = await import("@/lib/computo/esportaComputo");
    const documento = proposta ? { ...baseline, voci: proposta.voci } : baseline;
    const anteprima = vociPerAnteprima(documento);
    return createPdfPreviewUrl(await generaDocumentoComputo(anteprima.voci, { companyId, titolo: documento.titolo,
      azienda: effectiveCompany?.name, colore: effectiveCompany?.brand_primary_color ?? undefined,
      coloreSecondario: effectiveCompany?.brand_secondary_color, presentazione: "preventivo", stato: "Bozza da confermare",
      ivaModalita: documento.ivaModalita, ivaAliquota: documento.ivaAliquota,
      parziale: anteprima.incomplete ? `${anteprima.incomplete} lavorazioni da completare. Gli importi mancanti non sono inclusi.` : undefined }));
  }, [baseline, companyId, effectiveCompany?.name, effectiveCompany?.brand_primary_color, effectiveCompany?.brand_secondary_color]);
  if (!open) return null;
  return <section className="flex min-h-0 flex-1 flex-col" aria-label="Computo nella conversazione con Silvio">
    {salvato && <div role="status" className="mx-3 my-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
      <span>Ultima versione salvata</span><Link className="font-medium text-emerald-800 underline" to={`${percorsoComputoNativo(id)}&fase=3`}>Apri preventivo</Link>
    </div>}
    {errore ? <div role="alert" className="m-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">{errore} {esisteNativo && <Link className="underline" to={`${percorsoComputoNativo(id)}&fase=3`}>Apri preventivo salvato</Link>} <button type="button" className="ml-2 underline" onClick={() => { setErrore(""); setBaseline(null); setLettura(n => n + 1); }}>Riprova</button></div>
      : baseline ? <ComputoSilvioAi bozza={baseline} companyId={companyId} draftId={id} open presentation="main-chat"
        initialMessages={initialMessages} autoStart={autoStart} initialInput={initialInput} fileIniziale={initialFile} fileIniziali={initialFiles}
        chiediChiusura={chiediChiusura} renderPdf={renderPdf} chiavePdf={`chat:${id}`}
        onOpenChange={valore => { if (!valore && !lock.current) onClose(); }} onApply={applica} />
        : <p role="status" className="p-4 text-sm text-slate-500">Preparo il preventivo nella conversazione…</p>}
  </section>;
}

import { quantitaRicevutaLegacy } from "@/lib/ddt/quantitaPerUnita";
/**
 * La bolla dal telefono, dopo la foto (12/11/2026). Due casi, la stessa finestra
 * «Controlla la bolla» in versione telefono (foto sopra, righe sotto):
 *
 *  · `RevisioneBollaTelefono` — l'AI ha letto il documento: si mostra cosa ha
 *    capito (fornitore, numero, righe) e chi può registrare bolle conferma o
 *    corregge. Si registra con `ddt_documento_registra`, come dall'ufficio.
 *  · `CompilaBollaTelefono` — l'AI è spenta (interruttore di chi può registrare):
 *    si scrive a mano guardando la foto, oppure si salva il solo documento e lo
 *    compila l'ufficio. La bolla nasce direttamente, come dal «Nuovo DDT».
 *
 * Con l'impostazione «Solo la foto» (Impostazioni → Acquisti e materiali) chi non
 * è ufficio non ha l'interruttore: la foto va in `ddt_documento_accoda`, che la
 * lascia «da leggere» finché l'ufficio non avvia l'AI o la compila a mano.
 *
 * In entrambi i casi la destinazione è quella scelta sul telefono: il cantiere, o
 * il magazzino (che per l'ufficio vuol dire «senza commessa»).
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useWarehouses } from "@/hooks/useWarehouses";
import {
  useDDTAttachments,
  useDDTRicezioneMutations,
  type DDTRigaNuova,
} from "@/hooks/useDDTRicezione";
import {
  destinazioneDocumento,
  documentiDb,
  leggiPersistente,
  type DocumentoPersistente,
} from "@/lib/ddt/documentiPersistenti";
import { leggiDDTdaAI } from "@/lib/ddt/letturaAI";
import { completaLetturaConTelefono, type RiferimentiTelefono } from "@/lib/ddt/riferimentiTelefono";
import { righeNonRese, righeTelefonoValide, righeVisteValide, rigaDaRigaVista } from "@/lib/ddt/righeViste";
import { abbinaFornitore, type FornitoreInRubrica } from "@/lib/ddt/abbinaFornitore";
import type { TestataBolla } from "@/lib/ddt/righeBolla";
import {
  avvisaEsitoCarico,
  caricaAlSalvataggio,
  mostraSpuntaCarico,
} from "@/lib/ddt/caricoAlSalvataggio";
import { FinestraBollaFotoRighe } from "./FinestraBollaFotoRighe";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Chi può registrare una bolla letta (`ddt_documento_registra`). */
export function puoRegistrareBolle(p: {
  solaLettura: boolean; isAdmin: boolean; canEditOrders: boolean; canManagePurchasing: boolean; canEditWarehouse: boolean;
}): boolean {
  return !p.solaLettura && (p.isAdmin || p.canEditOrders || p.canManagePurchasing || p.canEditWarehouse);
}

/** Chi può far nascere una bolla senza lettura (inserimento diretto: acquisti). */
export function puoCompilareSenzaAI(p: { solaLettura: boolean; isAdmin: boolean; canManagePurchasing: boolean }): boolean {
  return !p.solaLettura && (p.isAdmin || p.canManagePurchasing);
}

function useRubrica(companyId: string | null | undefined) {
  return useQuery<FornitoreInRubrica[]>({
    queryKey: ["ddt-fornitori-abbinamento", companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name, vat_number, fiscal_code")
        .eq("company_id", companyId!)
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as unknown as FornitoreInRubrica[];
    },
  });
}

const oggi = () => format(new Date(), "yyyy-MM-dd");

// ─── L'AI ha letto: conferma o correggi ─────────────────────────────────────

/** Il magazzino che il telefono propone: quello del documento, il predefinito, il primo. Nessuno: carico in sospeso. */
export function magazzinoProposto(
  documento: Pick<DocumentoPersistente, "warehouse_id">,
  predefinito: { id: string } | null | undefined,
): string | null {
  return documento.warehouse_id ?? predefinito?.id ?? null;
}

export function RevisioneBollaTelefono({
  documento,
  etichettaCantiere,
  onChiudi,
}: {
  documento: DocumentoPersistente;
  /** «SIM-1 · Via Roma» oppure «Magazzino». */
  etichettaCantiere: string;
  onChiudi: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const magazzini = useWarehouses();
  const rubrica = useRubrica(documento.company_id);
  const destinazione: TestataBolla["destinazione"] = destinazioneDocumento(documento);
  const caricamento = useQuery({
    queryKey: ["ddt-revisione-telefono", documento.id, documento.updated_at],
    staleTime: Infinity,
    queryFn: async () => {
      const job = await leggiPersistente(documento.id);
      const files: File[] = [];
      for (const f of job.files) {
        const percorso = f.prepared_path ?? f.path;
        const { data, error } = await supabase.storage.from(f.bucket ?? "ddt-documenti").download(percorso);
        if (error || !data) throw new Error("Originale non disponibile: riprova");
        files.push(new File([data], f.prepared_name ?? f.name, { type: f.prepared_mime ?? f.mime }));
      }
      return {
        files, result: job.result ?? {},
        riferimenti: job.files[0]?.riferimenti_telefono,
        righeTelefono: job.files[0]?.righe_telefono,
        righeViste: job.files[0]?.righe_viste_telefono,
      };
    },
  });
  // Quello che l'AI ha letto è il punto di partenza; le correzioni stanno sopra.
  const iniziale = useMemo(() => {
    if (!caricamento.data) return null;
    const letta = completaLetturaConTelefono(leggiDDTdaAI(caricamento.data.result), caricamento.data.riferimenti);
    return {
      testata: {
        numero: letta.numero ?? "",
        data: letta.data ?? oggi(),
        supplierId: abbinaFornitore(letta, rubrica.data ?? [])?.id ?? null,
        orderId: documento.order_id,
        destinazione,
      } as TestataBolla,
      righe: letta.righe,
      fornitoreLetto: letta.fornitoreNome,
    };
  }, [caricamento.data, rubrica.data, documento.order_id, destinazione]);
  const [correzioni, setCorrezioni] = useState<Partial<TestataBolla>>({});
  const [righeCorrette, setRighe] = useState<DDTRigaNuova[] | null>(null);
  const testata = iniziale ? { ...iniziale.testata, ...correzioni } : null;
  const righe = useMemo(() => righeCorrette ?? iniziale?.righe ?? [], [righeCorrette, iniziale]);
  const fornitoreLetto = iniziale?.fornitoreLetto ?? null;
  // 25/11/2026 — Una lettura su otto perdeva una riga di merce senza dirlo (warnings vuoto,
  // confidenza 0,95). Il telefono aveva già contato le righe sul foglio: se sono di più, si avvisa.
  const righeTelefono = righeTelefonoValide(caricamento.data?.righeTelefono);
  // Il testo di quelle righe è già sul documento: quella che manca si aggiunge da lì,
  // senza richiamare il modello. La riga nasce `manuale`, come ogni riga scritta a mano.
  const viste = useMemo(() => righeVisteValide(caricamento.data?.righeViste), [caricamento.data?.righeViste]);
  const nonRese = useMemo(() => (viste ? righeNonRese(viste, righe) : []), [viste, righe]);
  const [carica, setCarica] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // 12/11/2026 — Senza magazzini la bolla si registra lo stesso (warehouse_id nullo,
  // carico in sospeso); con più magazzini si propone il predefinito o il primo, e
  // l'ufficio lo cambia dalla pagina della bolla. Se il telefono non vede i
  // magazzini, sceglie `ddt_documento_registra` (uno solo: quello; più: il predefinito).
  const magazzino = magazzinoProposto(documento, magazzini.defaultWarehouse);
  const senzaMagazzino = destinazione === "magazzino" && !magazzino && magazzini.isFetched && !magazzini.warehouses?.length;
  const spunta = mostraSpuntaCarico({ destinazione, puoMagazzino: permessi.canEditWarehouse && !permessi.solaLettura });

  const registra = async () => {
    if (!testata) return;
    setSalvando(true);
    try {
      const { data, error } = await documentiDb.rpc("ddt_documento_registra", {
        p_id: documento.id,
        p_altra_versione: false,
        p_dati: {
          order_id: testata.orderId,
          supplier_id: testata.supplierId,
          numero_ddt: testata.numero.trim(),
          data_ricezione: testata.data,
          destinazione,
          warehouse_id: destinazione === "magazzino" ? magazzino : null,
          righe,
        },
      });
      if (error) throw error;
      toast.success(t("Bolla registrata"));
      if (spunta && carica) avvisaEsitoCarico(await caricaAlSalvataggio(data as string), testata.numero.trim());
      void qc.invalidateQueries({ queryKey: ["ddt-documenti"] });
      onChiudi();
    } catch (e) {
      toast.error(t("Bolla non registrata"), { description: (e as { message?: string })?.message });
    } finally {
      setSalvando(false);
    }
  };

  if (caricamento.isError)
    return (
      <div role="alert" className="rounded-xl border p-3 text-sm">
        {(caricamento.error as Error).message}
        <button type="button" className="ml-2 underline" onClick={() => void caricamento.refetch()}>{t("Riprova")}</button>
        <button type="button" className="ml-2 underline" onClick={onChiudi}>{t("Chiudi")}</button>
      </div>
    );
  if (!caricamento.data || !testata)
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {t("Apro la bolla letta…")}
      </p>
    );
  return (
    <FinestraBollaFotoRighe
      open
      onOpenChange={(v) => { if (!v) onChiudi(); }}
      titolo={t("Ecco cosa ha letto l'AI")}
      files={caricamento.data.files}
      letturaOriginale={caricamento.data.result}
      companyId={documento.company_id}
      testata={testata}
      onTestataChange={(p) => setCorrezioni((c) => ({ ...c, ...p }))}
      righe={righe}
      onRigheChange={setRighe}
      fornitoreLetto={testata.supplierId ? null : fornitoreLetto}
      commessaFissa={etichettaCantiere}
      avvisi={righeTelefono && righe.length < righeTelefono
        ? [t("Sul foglio si vedevano {viste} righe di merce, qui ce ne sono {lette}: controlla che non ne manchi una.", { viste: righeTelefono, lette: righe.length })]
        : []}
      stato={
        <>
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
            {t("Controlla fornitore, numero e righe, poi conferma. Si corregge tutto toccando i campi.")}
          </p>
          {nonRese.length > 0 && (
            <div className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <p className="font-medium">{t("Sul foglio si vedevano anche queste righe")}</p>
              <ul className="mt-1 space-y-1">
                {nonRese.map((riga, i) => (
                  <li key={`${i}-${riga}`} className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 break-words font-mono">{riga}</span>
                    <button
                      type="button"
                      className="shrink-0 underline"
                      onClick={() => setRighe([...righe, rigaDaRigaVista(riga, righe.length + 1)])}
                    >
                      {t("Aggiungi")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {senzaMagazzino && (
            <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {t("L'azienda non ha ancora un magazzino: la bolla si registra e il carico resta in sospeso finché l'ufficio non ne sceglie uno.")}
            </p>
          )}
        </>
      }
      carico={{ visibile: spunta && !senzaMagazzino, valore: carica, onChange: setCarica }}
      conferma={{
        etichetta: t("Conferma la bolla"),
        onConferma: () => void registra(),
        inCorso: salvando,
      }}
      etichettaChiudi="Dopo"
    />
  );
}

// ─── Senza AI: si scrive a mano, o la compila l'ufficio ─────────────────────

export function CompilaBollaTelefono({
  files,
  companyId,
  orderId,
  riferimenti,
  etichettaCantiere,
  onFatto,
  onChiudi,
}: {
  files: File[];
  companyId: string;
  orderId: string | null;
  riferimenti?: RiferimentiTelefono;
  etichettaCantiere: string;
  onFatto: () => void;
  onChiudi: () => void;
}) {
  const tr = useT();
  const permessi = usePermissions();
  const { createDDT } = useDDTRicezioneMutations(null);
  const { uploadMainDDT, uploadAttachments } = useDDTAttachments();
  const destinazione: TestataBolla["destinazione"] = orderId ? "cantiere" : "magazzino";
  const [testata, setTestata] = useState<TestataBolla>({
    numero: riferimenti?.numero ?? "", data: riferimenti?.data ?? oggi(), supplierId: null, orderId, destinazione,
  });
  const [righe, setRighe] = useState<DDTRigaNuova[]>([]);
  const [carica, setCarica] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const spunta = mostraSpuntaCarico({ destinazione, puoMagazzino: permessi.canEditWarehouse && !permessi.solaLettura });
  const pagine = useMemo(() => files, [files]);

  const salva = async () => {
    setSalvando(true);
    try {
      const creata = await createDDT.mutateAsync({
        silenzioso: true,
        soloDocumento: true,
        magazzinoFacoltativo: true,
        order_id: orderId,
        supplier_id: testata.supplierId,
        destinazione,
        righe,
        numero_ddt: testata.numero.trim(),
        data_ricezione: testata.data,
        quantita_ricevuta: quantitaRicevutaLegacy(righe),
        stato: "atteso",
      });
      await uploadMainDDT.mutateAsync({ ddtId: creata.id, file: files[0], silenzioso: true });
      if (files.length > 1)
        await uploadAttachments.mutateAsync({ ddtId: creata.id, files: files.slice(1).map((file) => ({ file, kind: "bolla" as const })) });
      toast.success(tr("Bolla registrata"));
      if (spunta && carica) avvisaEsitoCarico(await caricaAlSalvataggio(creata.id), testata.numero.trim());
      onFatto();
    } catch (e) {
      toast.error(tr("Bolla non registrata: le foto restano qui"), { description: (e as { message?: string })?.message });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <FinestraBollaFotoRighe
      open
      onOpenChange={(v) => { if (!v) onChiudi(); }}
      titolo={tr("Compila la bolla")}
      files={pagine}
      companyId={companyId}
      testata={testata}
      onTestataChange={(p) => setTestata((t) => ({ ...t, ...p }))}
      righe={righe}
      onRigheChange={setRighe}
      commessaFissa={etichettaCantiere}
      carico={{ visibile: spunta, valore: carica, onChange: setCarica }}
      conferma={{ etichetta: tr("Registra la bolla"), onConferma: () => void salva(), inCorso: salvando }}
      fornitoreLetto={testata.supplierId ? null : riferimenti?.fornitore}
      etichettaChiudi="Indietro"
    />
  );
}

/** «La compila l'ufficio»: nasce la bolla col solo documento, senza numero né righe. */
export function useSalvaSoloDocumento() {
  const { createDDT } = useDDTRicezioneMutations(null);
  const { uploadMainDDT, uploadAttachments } = useDDTAttachments();
  return async (files: File[], orderId: string | null) => {
    const creata = await createDDT.mutateAsync({
      silenzioso: true,
      soloDocumento: true,
      numeroFacoltativo: true,
      magazzinoFacoltativo: true,
      order_id: orderId,
      destinazione: orderId ? "cantiere" : "magazzino",
      numero_ddt: "",
      data_ricezione: oggi(),
      quantita_ricevuta: 0,
      stato: "atteso",
      righe: [],
    });
    await uploadMainDDT.mutateAsync({ ddtId: creata.id, file: files[0], silenzioso: true });
    if (files.length > 1)
      await uploadAttachments.mutateAsync({ ddtId: creata.id, files: files.slice(1).map((file) => ({ file, kind: "bolla" as const })) });
    return creata.id;
  };
}

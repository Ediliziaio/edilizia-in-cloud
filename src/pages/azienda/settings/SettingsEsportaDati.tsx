/**
 * SettingsEsportaDati — porta via i dati dell'azienda.
 *
 * Si parte da «a cosa ti serve» (commercialista, altro gestionale, scelgo io):
 * la risposta sceglie elenchi, periodo e formato, e tutto resta correggibile.
 * Accanto agli elenchi c'è quante righe usciranno davvero.
 *
 * «Tutto, ma proprio tutto» è un'altra cosa: lo prepara il server, solo per gli
 * amministratori (ArchivioCompleto).
 *
 * Su mobile questa pagina non c'è: la regola del prodotto è che su telefono non
 * si scarica niente, e un archivio da decine di MB su rete mobile è il caso in
 * cui quella regola ha più ragione.
 */
import { useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useSicurezzaAuthorization } from "@/hooks/useSicurezzaAuthorization";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, Loader2, Smartphone, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { logger } from "@/utils/logger";
import {
  TABELLE_EXPORT,
  GRUPPI_EXPORT,
  ELENCHI_COMMERCIALISTA,
  ELENCHI_GESTIONALE,
  contaRighe,
  csvDaRighe,
  scaricaTabella,
  nomeArchivio,
  riepilogoTestuale,
  type EsitoTabella,
} from "@/lib/export/esportaDatiAzienda";
import { colonneDaLeggere } from "@/lib/export/colonneEsportazione";
import { creaExcel, foglioLeggibile, nomeFoglio, risolviNomi, type FoglioLeggibile, type Nomi } from "@/lib/export/excelEsportazione";
import { PERIODI_EXPORT, periodoScelto, type SceltaPeriodo } from "@/lib/export/periodoEsportazione";
import { inFila } from "@/lib/export/inFila";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import ArchivioCompleto from "@/components/settings/ArchivioCompleto";

type Scopo = "commercialista" | "gestionale" | "mano" | "tutto";
type Formato = "xlsx" | "zip";

/** Oltre, Excel nel browser diventa lento e pesante: si consiglia il CSV. */
const TANTE_RIGHE = 50_000;

export default function SettingsEsportaDati() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const isMobile = useIsMobile();
  // L'archivio contiene contatti e anagrafiche dei clienti: oltre alla voce
  // Sicurezza (che apre la pagina) serve «Esporta Clienti».
  const { canExportClients: nativoEsporta, isAdmin } = usePermissions();
  // E il «nega» di «Esportare archivio aziendale» (20300131024800), che ricontrolla il registro.
  const sicurezza = useSicurezzaAuthorization();
  const canExportClients = nativoEsporta && sicurezza.archivio;
  const companyId = effectiveCompany?.id;

  const [scopo, setScopo] = useState<Scopo>("commercialista");
  const [scelti, setScelti] = useState<string[]>(ELENCHI_COMMERCIALISTA);
  const [formato, setFormato] = useState<Formato>("xlsx");
  const [sceltaPeriodo, setSceltaPeriodo] = useState<SceltaPeriodo>("anno");
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [conCestino, setConCestino] = useState(false);

  const [inCorso, setInCorso] = useState(false);
  const [fatte, setFatte] = useState(0);
  const [inLavorazione, setInLavorazione] = useState<string | null>(null);
  const [esiti, setEsiti] = useState<EsitoTabella[] | null>(null);

  const periodo = useMemo(() => periodoScelto(sceltaPeriodo, dal, al), [sceltaPeriodo, dal, al]);
  const periodoSbagliato = periodo === undefined;

  const conteggi = useQueries({
    queries: TABELLE_EXPORT.map((t) => ({
      queryKey: ["esporta-dati-conteggio", companyId, t.tabella, periodo ?? null, conCestino],
      queryFn: () => inFila(() => contaRighe(t.tabella, companyId!, { periodo, conCestino })),
      enabled: scopo !== "tutto" && !!companyId && !isMobile && canExportClients && !periodoSbagliato && !inCorso && scelti.includes(t.tabella),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  const righeDi = new Map(TABELLE_EXPORT.map((t, i) => [t.tabella, conteggi[i]]));
  const righeTotali = scelti.reduce((somma, t) => somma + (righeDi.get(t)?.data ?? 0), 0);

  if (isMobile) {
    return (
      <Alert>
        <Smartphone className="h-4 w-4" aria-hidden="true" />
        <AlertTitle data-guida-mobile="esporta">{tr("Da computer")}</AlertTitle>
        <AlertDescription data-guida-mobile="archivio">
          {tr("L'esportazione dei dati aziendali produce un archivio che può pesare parecchio: si fa da computer, non da telefono.")}
        </AlertDescription>
      </Alert>
    );
  }

  const scegliScopo = (nuovo: Scopo) => {
    setScopo(nuovo);
    if (nuovo === "commercialista") {
      setScelti(ELENCHI_COMMERCIALISTA);
      setFormato("xlsx");
      setSceltaPeriodo("anno");
    } else if (nuovo === "gestionale") {
      setScelti(ELENCHI_GESTIONALE);
      setFormato("zip");
      setSceltaPeriodo("tutto");
    }
  };

  const cambiaElenchi = (tabelle: string[], dentro: boolean) => {
    setScopo("mano");
    setScelti((prima) => TABELLE_EXPORT.map((t) => t.tabella).filter((t) => (tabelle.includes(t) ? dentro : prima.includes(t))));
  };

  const esporta = async () => {
    if (!canExportClients) return;
    if (!companyId) {
      toast.error(tr("Scegli prima un'azienda"));
      return;
    }
    if (periodoSbagliato || scelti.length === 0) return;
    setInCorso(true);
    setFatte(0);
    setEsiti(null);

    const risultati: EsitoTabella[] = [];
    const fogli: FoglioLeggibile[] = [];
    const csv: Array<{ nome: string; testo: string }> = [];
    const nomi: Nomi = new Map();
    const filtro = { periodo, conCestino };
    try {
      for (const t of TABELLE_EXPORT.filter((x) => scelti.includes(x.tabella))) {
        setInLavorazione(t.etichetta);
        const esito: EsitoTabella = { tabella: t.tabella, etichetta: t.etichetta, righe: 0 };
        try {
          if (formato === "xlsx") {
            const righe = await scaricaTabella(t.tabella, companyId, { ...filtro, colonne: colonneDaLeggere(t.tabella) });
            const nonLetti = await risolviNomi(t.tabella, righe, companyId, nomi);
            const foglio = foglioLeggibile(nomeFoglio(t.etichetta), t.tabella, righe, nomi);
            fogli.push(foglio);
            esito.righe = righe.length;
            const avvisi = [
              nonLetti.length > 0 ? "alcuni nomi collegati non si sono potuti leggere" : null,
              foglio.accorciati > 0 ? `testi troppo lunghi per Excel, accorciati: ${foglio.accorciati}` : null,
            ].filter(Boolean);
            if (avvisi.length > 0) esito.avviso = avvisi.join("; ");
          } else {
            const righe = await scaricaTabella(t.tabella, companyId, filtro);
            // BOM: senza, Excel apre l'UTF-8 con gli accenti rotti.
            if (righe.length > 0) csv.push({ nome: `${t.file}.csv`, testo: "\uFEFF" + csvDaRighe(righe) });
            esito.righe = righe.length;
          }
        } catch (err) {
          // Un elenco che non si legge non ferma l'export e non sparisce in
          // silenzio: finisce nel riepilogo, con il motivo in italiano (il testo
          // tecnico resta nel registro del browser).
          esito.errore = userErrorMessage(err, "errore di lettura");
          logger.warn(`Export: tabella ${t.tabella} non esportata`, err);
        }
        risultati.push(esito);
        setFatte((n) => n + 1);
      }

      setInLavorazione(null);
      const leggimi = riepilogoTestuale(risultati, effectiveCompany?.name, new Date(), { ...filtro, soloVisibile: !isAdmin });
      let blob: Blob;
      if (formato === "xlsx") {
        blob = await creaExcel(leggimi, fogli);
      } else {
        // JSZip si carica solo ora, quando serve davvero.
        const { default: JSZip } = await import("jszip");
        const zip = new JSZip();
        for (const f of csv) zip.file(f.nome, f.testo);
        zip.file("LEGGIMI.txt", leggimi);
        blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      }

      // Prima il registro, poi il file: senza registrazione non si scarica.
      await registraEsportazioneCrm({
        companyId,
        oggetto: "archivio_azienda",
        formato,
        righe: risultati.reduce((somma, r) => somma + r.righe, 0),
        filtri: {
          periodo: periodo ? `${periodo.dal} / ${periodo.al}` : "tutto",
          cestino: conCestino,
          elenchi: Object.fromEntries(risultati.map((r) => [r.tabella, r.errore ? "non esportato" : r.righe])),
        },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeArchivio(effectiveCompany?.name, new Date(), formato);
      a.click();
      URL.revokeObjectURL(url);

      setEsiti(risultati);
      const falliti = risultati.filter((r) => r.errore).length;
      if (falliti > 0) {
        toast.warning(tr("Archivio scaricato, ma incompleto"), {
          description: tr("Elenchi non esportati: {n}. Il motivo è nel riepilogo qui sotto e dentro il file.", { n: falliti }),
        });
      } else {
        toast.success(tr("Archivio scaricato"));
      }
    } catch (err) {
      logger.error("Export dati azienda fallito:", err);
      toast.error(tr("Esportazione non riuscita"), {
        description: messaggioEsportazioneNonRiuscita(err),
      });
    } finally {
      setInCorso(false);
      setInLavorazione(null);
    }
  };

  const daFare = scelti.length;
  const percentuale = daFare > 0 ? Math.round((fatte / daFare) * 100) : 0;
  const falliti = esiti?.filter((e) => e.errore) ?? [];
  const numero = (n: number) => n.toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions);

  const scopi: Array<{ id: Scopo; titolo: string; testo: string }> = [
    { id: "commercialista", titolo: tr("Per il commercialista"), testo: tr("Documenti emessi, fatture ricevute, costi, scadenze e fornitori in un Excel.") },
    { id: "gestionale", titolo: tr("Per cambiare gestionale"), testo: tr("Tutti gli elenchi, con tutte le colonne, in file CSV.") },
    { id: "mano", titolo: tr("Scelgo io"), testo: tr("Decidi elenchi, periodo e formato.") },
    ...(isAdmin ? [{ id: "tutto" as const, titolo: tr("Tutto, ma proprio tutto"), testo: tr("Ogni dato e ogni file, preparati dal server.") }] : []),
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base" id="esporta-scopo">{tr("A cosa ti serve?")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <RadioGroup value={scopo} onValueChange={(v) => scegliScopo(v as Scopo)} disabled={inCorso} aria-labelledby="esporta-scopo" className={cn("grid gap-2", isAdmin ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3")}>
            {scopi.map((s) => (
              <Label
                key={s.id}
                htmlFor={`scopo-${s.id}`}
                className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border p-3 font-normal", scopo === s.id && "border-primary bg-primary/5")}
              >
                <RadioGroupItem value={s.id} id={`scopo-${s.id}`} className="mt-0.5 shrink-0" aria-describedby={`scopo-${s.id}-testo`} aria-label={s.titolo} />
                <span className="space-y-1">
                  <span className="block text-sm font-medium">{s.titolo}</span>
                  <span id={`scopo-${s.id}-testo`} className="block text-xs text-muted-foreground">{s.testo}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>

          {scopo === "tutto" ? companyId && <ArchivioCompleto key={companyId} companyId={companyId} /> : <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="esporta-periodo">{tr("Periodo")}</Label>
              <Select value={sceltaPeriodo} onValueChange={(v) => setSceltaPeriodo(v as SceltaPeriodo)} disabled={inCorso}>
                <SelectTrigger id="esporta-periodo" className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PERIODI_EXPORT.map((p) => <SelectItem key={p.id} value={p.id}>{tr(p.etichetta)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {sceltaPeriodo === "date" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="esporta-dal">{tr("Dal")}</Label>
                  <Input id="esporta-dal" type="date" value={dal} onChange={(e) => setDal(e.target.value)} disabled={inCorso} className="w-40" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="esporta-al">{tr("Al")}</Label>
                  <Input id="esporta-al" type="date" value={al} onChange={(e) => setAl(e.target.value)} disabled={inCorso} className="w-40" />
                </div>
              </>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="esporta-formato">{tr("Formato")}</Label>
              <Select value={formato} onValueChange={(v) => setFormato(v as Formato)} disabled={inCorso}>
                <SelectTrigger id="esporta-formato" className="w-72"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="xlsx">{tr("Excel, da leggere")}</SelectItem>
                  <SelectItem value="zip">{tr("CSV, tutte le colonne (zip)")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {periodoSbagliato && (
            <p role="alert" className="text-sm text-destructive">{tr("Indica due date, con la prima non dopo la seconda.")}</p>
          )}

          <div className="-mb-4 gap-x-6 md:columns-2 lg:columns-3">
            {GRUPPI_EXPORT.map((gruppo) => {
              const tabelle = TABELLE_EXPORT.filter((t) => t.gruppo === gruppo);
              const presi = tabelle.filter((t) => scelti.includes(t.tabella)).length;
              return (
                <fieldset key={gruppo} className="mb-4 min-w-0 break-inside-avoid">
                  <legend className="sr-only">{tr(gruppo)}</legend>
                  <label className="flex cursor-pointer items-center gap-2 border-b pb-1.5 text-sm font-medium">
                    <Checkbox
                      checked={presi === tabelle.length ? true : presi > 0 ? "indeterminate" : false}
                      onCheckedChange={() => cambiaElenchi(tabelle.map((t) => t.tabella), presi !== tabelle.length)}
                      disabled={inCorso}
                      aria-label={tr("Tutto: {gruppo}", { gruppo: tr(gruppo) })}
                    />
                    {tr(gruppo)}
                  </label>
                  {tabelle.map((t) => {
                    const preso = scelti.includes(t.tabella);
                    const conteggio = righeDi.get(t.tabella);
                    return (
                      <label key={t.tabella} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                        <Checkbox checked={preso} onCheckedChange={(v) => cambiaElenchi([t.tabella], v === true)} disabled={inCorso} aria-label={tr(t.etichetta)} />
                        <span className={cn("min-w-0 flex-1", !preso && "text-muted-foreground")}>{tr(t.etichetta)}</span>
                        {preso && typeof conteggio?.data === "number" && (
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{numero(conteggio.data)}</span>
                        )}
                        {preso && conteggio?.isFetching && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />}
                      </label>
                    );
                  })}
                </fieldset>
              );
            })}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={conCestino} onCheckedChange={(v) => setConCestino(v === true)} disabled={inCorso} aria-label={tr("Includi anche cestino e costi annullati")} />
            {tr("Includi anche cestino e costi annullati")}
          </label>

          <div className="space-y-1 text-xs text-muted-foreground">
            <p>{tr("Non ci sono prima nota, movimenti bancari, dipendenti e file allegati.")}</p>
            {sceltaPeriodo !== "tutto" && <p>{tr("Fornitori, anagrafiche, giacenze, impianti e contratti escono sempre interi: il periodo non li riguarda.")}</p>}
            {!isAdmin && <p>{tr("Escono solo i dati che il tuo ruolo può vedere: un elenco può essere parziale o vuoto.")}</p>}
            <p>{tr("Il file contiene dati personali: non lasciarlo su un computer condiviso e non mandarlo per email senza cifrarlo.")}</p>
          </div>
          {formato === "xlsx" && righeTotali > TANTE_RIGHE && (
            <p className="flex items-start gap-2 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
              {tr("Sono {n} righe: con così tante l'Excel può essere lento. Il formato CSV regge meglio.", { n: numero(righeTotali) })}
            </p>
          )}

          {inCorso && (
            <div className="space-y-2">
              <Progress value={percentuale} className="h-2 bg-muted-foreground/15" aria-label={tr("Avanzamento dell'esportazione")} />
              <p role="status" className="text-xs text-muted-foreground">
                {inLavorazione ? tr("Sto raccogliendo: {inLavorazione}", { inLavorazione: tr(inLavorazione) }) : tr("Preparo l'archivio…")}
                {" "}({fatte}/{daFare})
              </p>
            </div>
          )}

          {canExportClients ? (
            <Button onClick={esporta} disabled={inCorso || daFare === 0 || periodoSbagliato} className="gap-2">
              {inCorso ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
              {inCorso
                ? tr("Esportazione in corso…")
                : daFare === 0
                  ? tr("Scegli almeno un elenco")
                  : formato === "xlsx" ? tr("Scarica l'Excel") : tr("Scarica i CSV (zip)")}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr("Per scaricare l'archivio serve anche il permesso «Esporta Clienti»: chiedilo a un amministratore.")}
            </p>
          )}
          </>}
        </CardContent>
      </Card>

      {esiti && scopo !== "tutto" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              {falliti.length === 0
                ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                : <AlertTriangle className="h-4 w-4 text-orange-600" aria-hidden="true" />}
              {tr("Ultimo archivio")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {esiti.map((e) => (
              <div key={e.tabella} className="flex items-baseline justify-between gap-3 border-b py-1 last:border-b-0">
                <span className={e.errore ? "text-destructive" : ""}>{tr(e.etichetta)}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {e.errore ? tr("non esportato — {errore}", { errore: e.errore }) : e.righe === 1 ? tr("1 riga") : tr("{n} righe", { n: numero(e.righe) })}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

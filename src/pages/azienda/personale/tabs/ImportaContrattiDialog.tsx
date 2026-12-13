import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { readAllPages } from "@/lib/personale/readAllPages";
import { sceltaCoerente } from "@/lib/paghe/identitaDocumento";
/**
 * «Importa contratti ed elenco»: il titolare trascina le ricevute UniLav (PDF, anche in uno ZIP)
 * e/o l'ELENCO DIPENDENTI (Excel) mandati dal consulente. Il gestionale li legge senza AI,
 * li abbina alle schede (codice fiscale, poi nome) e SEGNALA ogni differenza con la scheda:
 * non modifica mai una scheda. Le ricevute UniLav, se vuoi, si allegano al fascicolo di ognuno.
 */
import { useCallback, useMemo, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Paperclip } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { espandiFile, righePerPagina, type FilePaghe } from "@/lib/paghe/pdfBustePaga";
import {
  abbinaPersona, differenzeElenco, differenzeUnilav, leggiElencoDipendenti, leggiUnilav, TITOLO_COMUNICAZIONE,
  type Abbinamento, type DatiUnilav, type Differenza, type ProfiloPerContratti, type RigaElenco,
} from "@/lib/paghe/lettoreUnilav";
import { uploadHrFile } from "@/hooks/useHrDocumenti";

interface VoceUnilav { chiave: string; file: FilePaghe; dati: DatiUnilav; profiloId: string | null; per: Abbinamento["per"] | "scelto" | null; giaPresente: boolean; includi: boolean }
interface VoceElenco { chiave: string; riga: RigaElenco; profiloId: string | null; per: Abbinamento["per"] | "scelto" | null }

const NESSUNO = "__nessuno__";
const data = (s: string | null | undefined) => (s ? s.split("-").reverse().join("/") : "—");
const PER: Record<string, string> = { codice_fiscale: "codice fiscale", scelto: "scelto da te" };
const nomeProfilo = (p: ProfiloPerContratti) => `${p.cognome ?? ""} ${p.nome ?? ""}`.trim();

function Differenze({ lista }: { lista: Differenza[] }) {
  if (!lista.length) return <span className="inline-flex items-center gap-1 text-xs text-green-700"><CheckCircle2 className="h-3.5 w-3.5" />Come in scheda</span>;
  return (
    <ul className="space-y-0.5 text-xs">
      {lista.map((d) => (
        <li key={d.campo} className="flex gap-1 text-amber-800">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span><b>{d.campo}</b>: scheda {d.scheda.match(/^\d{4}-\d{2}-\d{2}$/) ? data(d.scheda) : d.scheda}, documento {d.documento.match(/^\d{4}-\d{2}-\d{2}$/) ? data(d.documento) : d.documento}</span>
        </li>
      ))}
    </ul>
  );
}

export function ImportaContrattiDialog({ companyId, open, onOpenChange }: { companyId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const queryClient = useQueryClient();
  const t = useT();
  const [unilav, setUnilav] = useState<VoceUnilav[]>([]);
  const [elenco, setElenco] = useState<VoceElenco[]>([]);
  const [lettura, setLettura] = useState<string | null>(null);
  const [salvataggio, setSalvataggio] = useState(false);

  const { data: profili = [], isLoading: caricoProfili, isError: erroreProfili } = useQuery({
    queryKey: ["contratti-profili", companyId],
    queryFn: ({ signal }) => readAllPages<ProfiloPerContratti>((from, to) => supabase.from("hr_profili")
      .select("id, nome, cognome, codice_fiscale, data_assunzione, data_cessazione, tipo_contratto, livello_ccnl, mansione")
      .eq("company_id", companyId).order("cognome").order("id").range(from, to).abortSignal(signal)),
    enabled: open,
  });
  const { data: giaCaricati = [], isLoading: caricoUnilav, isError: erroreUnilav } = useQuery({
    queryKey: ["contratti-unilav-presenti", companyId],
    queryFn: ({ signal }) => readAllPages<{ hr_profilo_id: string; note: string | null }>((from, to) => supabase.from("hr_documenti")
      .select("hr_profilo_id, note").eq("company_id", companyId).eq("categoria", "unilav")
      .order("id").range(from, to).abortSignal(signal)),
    enabled: open,
  });
  const profiliPerId = useMemo(() => new Map(profili.map((p) => [p.id, p])), [profili]);
  const presente = useCallback((profiloId: string | null, protocollo: string | null) =>
    !!profiloId && !!protocollo && giaCaricati.some((g) => g.hr_profilo_id === profiloId && (g.note ?? "").split(" · ")[0] === `Protocollo ${protocollo}`), [giaCaricati]);

  const azzera = () => { setUnilav([]); setElenco([]); };
  const chiudi = (v: boolean) => { if (!v && !salvataggio && !lettura) { azzera(); onOpenChange(false); } };

  const onDrop = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setLettura("Apro i file…");
    try {
      const excel = files.filter((f) => /\.xlsx$/i.test(f.name));
      const altri = files.filter((f) => !/\.xlsx$/i.test(f.name));
      const nuoviElenco: VoceElenco[] = [];
      for (const f of excel) {
        setLettura(`Leggo ${f.name}…`);
        const ExcelJS = (await import("exceljs")).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        const righe: unknown[][] = [];
        wb.worksheets[0]?.eachRow({ includeEmpty: true }, (row) => { righe.push((row.values as unknown[]).slice(1)); });
        const lette = leggiElencoDipendenti(righe);
        if (!lette.length) toast.error(`In ${f.name} non trovo l'elenco: serve una colonna «NOME»`);
        for (const riga of lette) {
          nuoviElenco.push({ chiave: crypto.randomUUID(), riga, profiloId: null, per: null });
        }
      }
      const { pdf, scartati } = await espandiFile(altri);
      if (scartati.length) toast.info(`${scartati.length} file lasciati fuori (non sono PDF né Excel)`, { description: scartati.slice(0, 5).join(", ") });
      const nuoviUnilav: VoceUnilav[] = [];
      for (const [i, f] of pdf.entries()) {
        setLettura(`Leggo ${f.nome} (${i + 1} di ${pdf.length})…`);
        const righe = (await righePerPagina(f.byte)).flat();
        if (!righe.some((r) => /UniLav|Comunicazione Obbligatoria/i.test(r))) { toast.info(`${f.nome} non è una ricevuta UniLav: lasciato fuori`); continue; }
        const dati = leggiUnilav(righe);
        const abb = abbinaPersona({ codiceFiscale: dati.codiceFiscale, nome: `${dati.cognome ?? ""} ${dati.nome ?? ""}` }, profili);
        const gia = presente(abb?.profilo.id ?? null, dati.protocollo);
        nuoviUnilav.push({ chiave: crypto.randomUUID(), file: f, dati, profiloId: abb?.profilo.id ?? null, per: abb?.per ?? null, giaPresente: gia, includi: !!abb && !gia });
      }
      setUnilav((x) => [...x, ...nuoviUnilav]);
      setElenco((x) => [...x, ...nuoviElenco]);
    } catch (e) {
      logger.warn("[contratti] lettura non riuscita", e);
      toast.error("Non riesco ad aprire questi file", { description: "Controlla che siano PDF non protetti da password, ZIP o file Excel (.xlsx)." });
    } finally {
      setLettura(null);
    }
  }, [profili, presente]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop, disabled: !!lettura || salvataggio || caricoProfili || caricoUnilav || erroreUnilav || erroreProfili,
    accept: {
      "application/pdf": [".pdf"], "application/zip": [".zip"], "application/x-zip-compressed": [".zip"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
    },
  });

  const sceltaUnilav = (chiave: string, id: string) => setUnilav((v) => v.map((x) => x.chiave === chiave
    ? { ...x, profiloId: id === NESSUNO ? null : id, per: id === NESSUNO ? null : "scelto", giaPresente: presente(id === NESSUNO ? null : id, x.dati.protocollo), includi: id !== NESSUNO && !presente(id, x.dati.protocollo) }
    : x));
  const sceltaElenco = (chiave: string, id: string) => setElenco((v) => v.map((x) => x.chiave === chiave ? { ...x, profiloId: id === NESSUNO ? null : id, per: id === NESSUNO ? null : "scelto" } : x));

  const daAllegare = unilav.filter((x) => x.includi && x.profiloId && !x.giaPresente);

  const conflitto = daAllegare.some(v => !sceltaCoerente(v.dati.codiceFiscale, profiliPerId.get(v.profiloId!), profili));
  const sospeso = !daAllegare.length || salvataggio || !!lettura || caricoProfili || caricoUnilav || erroreUnilav || erroreProfili || conflitto;
  const allega = async () => {
    if (sospeso) return;
    const protocolli = daAllegare.map(v => v.dati.protocollo).filter(Boolean);
    if (new Set(protocolli).size !== protocolli.length || daAllegare.some(v => presente(v.profiloId, v.dati.protocollo))) {
      toast.warning(t("Verifica i documenti in archivio prima di ripetere il caricamento."));
      return;
    }
    setSalvataggio(true);
    let inserimentoTentato = false;
    let fatti = 0;
    try {
      const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
      for (const v of daAllegare) {
        const file = new File([v.file.byte as BlobPart], v.file.nome, { type: "application/pdf" });
        const { path, name } = await uploadHrFile(companyId, v.profiloId!, file);
        inserimentoTentato = true;
        const d = v.dati;
        const { error } = await supabase.from("hr_documenti").insert({
          company_id: companyId, hr_profilo_id: v.profiloId!, categoria: "unilav",
          titolo: `${TITOLO_COMUNICAZIONE[d.comunicazione]}${d.tipologiaTesto ? ` · ${d.tipologiaTesto.toLowerCase()}` : ""}`,
          ente: "Comunicazione obbligatoria (UniLav)", data_rilascio: d.dataInvio, data_scadenza: d.dataFine,
          scadenza_tipo: d.dataFine ? "data" : "non_prevista", alert_giorni_prima: 30,
          file_path: path, file_name: name, leggibilita_file: "leggibile", created_by: uid,
          note: `Protocollo ${d.protocollo ?? "—"}${d.dataInizio ? ` · rapporto dal ${data(d.dataInizio)}` : ""}${d.dataTrasformazione ? ` · trasformazione del ${data(d.dataTrasformazione)}` : ""}`,
        } as never);
        if (error) throw error;
        fatti += 1;
      }
      toast.success(`Allegate ${fatti} ricevute UniLav ai fascicoli`, { description: "Le schede non sono state modificate." });
      for (const k of ["hr-documenti", "hr-scadenze-counts", "hr-scadenze-azienda", "contratti-unilav-presenti"]) queryClient.invalidateQueries({ queryKey: [k] });
      azzera();
      onOpenChange(false);
    } catch (e) {
      logger.warn("[contratti] allegato non riuscito", e);
      if (inserimentoTentato) {
        // Ogni ricevuta ha una transazione distinta. Non eliminare file già referenziati.
        for (const k of ["hr-documenti", "hr-scadenze-counts", "hr-scadenze-azienda", "contratti-unilav-presenti"]) void queryClient.invalidateQueries({ queryKey: [k] });
        azzera();
        onOpenChange(false);
        toast.warning(t("Verifica i documenti in archivio prima di ripetere il caricamento."));
      } else toast.error("Non sono riuscito ad allegare i contratti");
    } finally {
      setSalvataggio(false);
    }
  };

  const selettore = (id: string | null, per: string | null, onChange: (id: string) => void) => (
    <div className="space-y-0.5">
      <Select value={id ?? NESSUNO} onValueChange={onChange}>
        <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NESSUNO}>Nessuno: scegli la persona</SelectItem>
          {profili.map((p) => <SelectItem key={p.id} value={p.id}>{nomeProfilo(p)} · {p.id.slice(-8)}</SelectItem>)}
        </SelectContent>
      </Select>
      {per && <p className="text-[11px] text-muted-foreground">per {PER[per]}</p>}
    </div>
  );

  const vuoto = !unilav.length && !elenco.length;
  return (
    <Dialog open={open} onOpenChange={chiudi}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importa contratti ed elenco dipendenti</DialogTitle>
          <DialogDescription>
            Trascina le ricevute UniLav (PDF o ZIP) e/o l'ELENCO DIPENDENTI (Excel). Li leggo senza intelligenza artificiale e ti segnalo ogni differenza con le schede: le schede non cambiano.
          </DialogDescription>
        </DialogHeader>

        <div {...getRootProps()} className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 text-center transition",
          vuoto ? "py-10" : "py-3", isDragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:bg-muted/40",
        )}>
          <input {...getInputProps()} />
          {erroreProfili || erroreUnilav ? <p className="text-sm text-destructive">Non riesco a leggere l'elenco dei dipendenti. Chiudi e riapri la finestra.</p>
            : lettura || caricoProfili || caricoUnilav ? <><Loader2 className="h-6 w-6 animate-spin text-primary" /><p className="text-sm">{lettura ?? "Preparo l'elenco dei dipendenti…"}</p></>
            : <><FileUp className="h-6 w-6 text-primary" aria-hidden="true" /><p className="text-sm font-medium">{vuoto ? "Trascina qui i file del consulente, o clicca per sceglierli" : "Aggiungi altri file"}</p>
              {vuoto && <p className="text-xs text-muted-foreground">Ricevute UniLav (PDF/ZIP) · ELENCO DIPENDENTI (.xlsx)</p>}</>}
        </div>

        {unilav.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Contratti (ricevute UniLav) <Badge variant="secondary">{unilav.length}</Badge></h3>
            <div className="overflow-x-auto rounded-lg border bg-white">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>
                  <th className="px-3 py-2">Persona</th><th className="px-3 py-2">Ricevuta</th><th className="px-3 py-2">Rispetto alla scheda</th><th className="px-3 py-2">Fascicolo</th>
                </tr></thead>
                <tbody>
                  {unilav.map((v) => {
                    const p = v.profiloId ? profiliPerId.get(v.profiloId) : null;
                    return (
                      <tr key={v.chiave} className="border-t align-top">
                        <td className="px-3 py-2">
                          <p className="font-medium">{`${v.dati.cognome ?? ""} ${v.dati.nome ?? ""}`.trim() || v.file.nome}</p>
                          {selettore(v.profiloId, v.per, (id) => sceltaUnilav(v.chiave, id))}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <p>{TITOLO_COMUNICAZIONE[v.dati.comunicazione]} · {v.dati.tipologiaTesto?.toLowerCase() ?? "—"}</p>
                          <p className="text-muted-foreground">dal {data(v.dati.dataInizio)}{v.dati.dataFine ? ` al ${data(v.dati.dataFine)}` : ""}{v.dati.dataTrasformazione ? ` · trasformato il ${data(v.dati.dataTrasformazione)}` : ""}</p>
                          <p className="text-muted-foreground">livello {v.dati.livello ?? "—"} · {v.dati.qualifica ?? "—"} · prot. {v.dati.protocollo ?? "—"}</p>
                        </td>
                        <td className="px-3 py-2">{p ? <Differenze lista={differenzeUnilav(v.dati, p)} /> : <span className="text-xs text-muted-foreground">Scegli la persona per il confronto</span>}</td>
                        <td className="px-3 py-2 text-xs">
                          {v.giaPresente ? <span className="text-muted-foreground">Già allegata</span> : (
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" checked={v.includi} disabled={!v.profiloId} onChange={(e) => setUnilav((x) => x.map((y) => y.chiave === v.chiave ? { ...y, includi: e.target.checked } : y))} />
                              Allega
                            </label>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {elenco.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Elenco dipendenti <Badge variant="secondary">{elenco.length}</Badge></h3>
            <div className="overflow-x-auto rounded-lg border bg-white">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>
                  <th className="px-3 py-2">Nell'elenco</th><th className="px-3 py-2">Scheda</th><th className="px-3 py-2">Rispetto alla scheda</th>
                </tr></thead>
                <tbody>
                  {elenco.map((v) => {
                    const p = v.profiloId ? profiliPerId.get(v.profiloId) : null;
                    return (
                      <tr key={v.chiave} className="border-t align-top">
                        <td className="px-3 py-2">
                          <p className="font-medium">{v.riga.nome}</p>
                          <p className="text-xs text-muted-foreground">{[v.riga.qualifica, v.riga.mansione?.toLowerCase(), v.riga.dataAssunzione && `dal ${data(v.riga.dataAssunzione)}`, v.riga.indeterminato ? "indeterminato" : v.riga.scadenza && `fino al ${data(v.riga.scadenza)}`].filter(Boolean).join(" · ")}</p>
                        </td>
                        <td className="px-3 py-2">{selettore(v.profiloId, v.per, (id) => sceltaElenco(v.chiave, id))}</td>
                        <td className="px-3 py-2">{p ? <Differenze lista={differenzeElenco(v.riga, p)} /> : <span className="text-xs text-muted-foreground">Nessuna scheda abbinata</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <p className="self-center text-xs text-muted-foreground">Nessuna scheda viene modificata: le differenze restano solo segnalate.</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => chiudi(false)} disabled={salvataggio}>Chiudi</Button>
            {conflitto && <p role="alert" className="text-destructive">{t("Controlla il codice fiscale e la persona selezionata.")}</p>}
            <Button onClick={allega} disabled={sospeso}>
              {salvataggio ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" aria-hidden="true" />}
              {daAllegare.length ? `Allega ${daAllegare.length} ${daAllegare.length === 1 ? "ricevuta" : "ricevute"} ai fascicoli` : "Niente da allegare"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

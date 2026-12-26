/**
 * Pagina della persona: le due cose che si fanno più spesso senza aprire la scheda intera (25/12/2026).
 * «Compila tutti» mette in una finestra sola i dati che mancano; «Carica» aggiunge documenti con tipo e scadenza.
 */
import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isValidIBAN } from "ibantools";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { rileggiDocumentiPersona } from "@/hooks/useHrDocumenti";
import { useHrSedi } from "@/hooks/useHrSedi";
import { useUpdateHrProfilo } from "@/hooks/useOrganigramma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { datiMancanti } from "@/lib/personale/datiMancanti";
import { caricaDocumentiPersona, type DocumentoDaCaricare } from "@/lib/personale/documentiNuovaPersona";
import { datiDaCodiceFiscale, pulisciProfilo, TIPI_CONTRATTO } from "@/lib/personale/schedaPersona";
import { profiloAttivoAllaData } from "@/lib/personale/statoContratto";
import { codiceFiscaleValido } from "@/lib/preventivatore/datiFiscaliCliente";
import type { HrProfilo } from "@/types/hr";
import type { HrDocumentoCategoria } from "@/types/hrDocumenti";
import { Campo, GrigliaCampi } from "./CampiScheda";
import { DocumentiNuovaPersona } from "./DocumentiNuovaPersona";

/** La mansione si sceglie dal catalogo, con le sue responsabilità: resta nella scheda. */
const SOLO_NELLA_SCHEDA = new Set(["mansione"]);
export const compilabiliInsieme = (mancanti: ReturnType<typeof datiMancanti>) => mancanti.filter((d) => !SOLO_NELLA_SCHEDA.has(d.chiave));

type Testi = Partial<Record<"codice_fiscale" | "data_nascita" | "sesso" | "telefono" | "email" | "indirizzo" | "cap_residenza" | "citta_residenza" | "contatto_emergenza_nome" | "contatto_emergenza_telefono" | "sede_id" | "tipo_contratto" | "data_assunzione" | "matricola" | "iban", string>>;

export function CompilaMancantiDialog({ p, tutti, mancanti, onClose }: { p: HrProfilo; tutti: HrProfilo[]; mancanti: ReturnType<typeof datiMancanti>; onClose: () => void }) {
  const t = useT();
  const { data: sedi } = useHrSedi();
  const salva = useUpdateHrProfilo();
  // Si fissano all'apertura: un campo appena scritto non deve sparire se l'elenco si aggiorna.
  const [chiavi] = useState(() => new Set(compilabiliInsieme(mancanti).map((d) => d.chiave)));
  const [dati, setDati] = useState<Testi>({});
  const scrivi = (campo: keyof Testi, valore: string) => setDati((prima) => {
    const dopo = { ...prima, [campo]: valore };
    // Dal codice fiscale si ricavano nascita e sesso: si propongono, chi scrive li può cambiare.
    if (campo === "codice_fiscale" && codiceFiscaleValido(valore.trim())) {
      const dalCf = datiDaCodiceFiscale(valore.trim());
      if (dalCf && !p.data_nascita && !prima.data_nascita) dopo.data_nascita = dalCf.data;
      if (dalCf && !p.sesso) dopo.sesso = dalCf.sesso;
    }
    return dopo;
  });
  const campo = (nome: keyof Testi) => ({ value: dati[nome] ?? "", onChange: (e: { target: { value: string } }) => scrivi(nome, e.target.value), autoComplete: "off" });
  const cf = (dati.codice_fiscale ?? "").trim(), iban = (dati.iban ?? "").replace(/\s/g, "");
  const scritti = Object.fromEntries(Object.entries(dati).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) as Testi;

  const invia = async (e: FormEvent) => {
    e.preventDefault();
    if (salva.isPending || !Object.keys(scritti).length) return;
    if (cf && tutti.some((x) => x.id !== p.id && x.codice_fiscale?.trim().toUpperCase() === cf.toUpperCase())) { toast.error(t("Esiste già un profilo con questo codice fiscale.")); return; }
    const nuovi = pulisciProfilo(scritti as Partial<HrProfilo>);
    try {
      await salva.mutateAsync({
        ...nuovi, ...(nuovi.data_assunzione ? { attivo: profiloAttivoAllaData({ ...p, ...nuovi } as Parameters<typeof profiloAttivoAllaData>[0]) } : {}),
        id: p.id, updated_at: p.updated_at,
      });
      onClose();
    } catch { /* il messaggio lo mostra il salvataggio; ciò che è scritto resta */ }
  };

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto && !salva.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Dati mancanti di {nome}", { nome: `${p.nome ?? ""} ${p.cognome ?? ""}`.trim() })}</DialogTitle>
          <DialogDescription>{t("Scrivi quelli che hai: gli altri restano da completare.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void invia(e)} className="space-y-5">
          <GrigliaCampi>
            {chiavi.has("codice_fiscale") && <Campo id="cm-cf" etichetta={t("Codice Fiscale")} avviso={cf.length >= 16 && !codiceFiscaleValido(cf) ? t("Il codice fiscale non torna: controllalo sul documento.") : undefined}><Input className="uppercase" {...campo("codice_fiscale")} /></Campo>}
            {chiavi.has("data_nascita") && <Campo id="cm-nascita" etichetta={t("Data di nascita")}><Input type="date" {...campo("data_nascita")} /></Campo>}
            {chiavi.has("telefono") && <Campo id="cm-telefono" etichetta={t("Telefono")}><Input type="tel" {...campo("telefono")} /></Campo>}
            {chiavi.has("email") && <Campo id="cm-email" etichetta={t("Email")}><Input type="email" {...campo("email")} /></Campo>}
            {chiavi.has("residenza") && !p.indirizzo && <Campo id="cm-indirizzo" etichetta={t("Indirizzo")} largo><Input {...campo("indirizzo")} /></Campo>}
            {chiavi.has("residenza") && !p.citta_residenza && <Campo id="cm-citta" etichetta={t("Città")}><Input {...campo("citta_residenza")} /></Campo>}
            {chiavi.has("residenza") && !p.cap_residenza && <Campo id="cm-cap" etichetta={t("CAP")}><Input inputMode="numeric" {...campo("cap_residenza")} /></Campo>}
            {chiavi.has("emergenza") && !p.contatto_emergenza_nome && <Campo id="cm-emergenza-nome" etichetta={t("In emergenza chiamare")}><Input {...campo("contatto_emergenza_nome")} /></Campo>}
            {chiavi.has("emergenza") && <Campo id="cm-emergenza" etichetta={t("Telefono di emergenza")}><Input type="tel" {...campo("contatto_emergenza_telefono")} /></Campo>}
            {chiavi.has("sede") && <Campo id="cm-sede" etichetta={t("Sede")}><UniformSelect className="w-full" {...campo("sede_id")}><option value="">{t("Non indicato")}</option>{sedi?.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</UniformSelect></Campo>}
            {chiavi.has("tipo_contratto") && <Campo id="cm-contratto" etichetta={t("Tipo di contratto")}><UniformSelect className="w-full" {...campo("tipo_contratto")}><option value="">{t("Non indicato")}</option>{TIPI_CONTRATTO.map((x) => <option key={x.value} value={x.value}>{t(x.label)}</option>)}</UniformSelect></Campo>}
            {chiavi.has("data_assunzione") && <Campo id="cm-assunzione" etichetta={t("Data di assunzione")}><Input type="date" {...campo("data_assunzione")} /></Campo>}
            {chiavi.has("matricola") && <Campo id="cm-matricola" etichetta={t("Matricola")}><Input {...campo("matricola")} /></Campo>}
            {chiavi.has("iban") && <Campo id="cm-iban" etichetta={t("IBAN per lo stipendio")} largo avviso={iban.length >= 15 && !isValidIBAN(iban.toUpperCase()) ? t("L'IBAN non torna: controlla le cifre.") : undefined}><Input {...campo("iban")} /></Campo>}
          </GrigliaCampi>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
            <Button type="submit" disabled={salva.isPending || !Object.keys(scritti).length}>{salva.isPending ? t("Salvataggio...") : t("Salva")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CaricaDocumentiDialog({ p, proposta, onClose }: { p: HrProfilo; proposta?: HrDocumentoCategoria; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [documenti, setDocumenti] = useState<DocumentoDaCaricare[]>([]);
  const [invio, setInvio] = useState(false);
  const carica = async () => {
    if (invio || !documenti.length) return;
    setInvio(true);
    const fuori = await caricaDocumentiPersona(p.company_id, p.id, documenti);
    rileggiDocumentiPersona(qc);
    setInvio(false);
    if (!fuori.length) { toast.success(t("Documenti salvati")); onClose(); return; }
    // Restano in elenco solo quelli non partiti: riprovando non si caricano doppi.
    setDocumenti((prima) => prima.filter((d) => fuori.includes(d.file.name)));
    toast.error(t("Non caricati: {nomi}. Riprova.", { nomi: fuori.join(", ") }));
  };
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto && !invio) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Carica documenti")}</DialogTitle>
          <DialogDescription>{`${p.nome ?? ""} ${p.cognome ?? ""}`.trim()}</DialogDescription>
        </DialogHeader>
        <fieldset disabled={invio} className="min-w-0"><DocumentiNuovaPersona proposta={proposta} documenti={documenti} onCambia={setDocumenti} /></fieldset>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" disabled={invio} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="button" disabled={invio || !documenti.length} onClick={() => void carica()}>{invio ? t("Salvataggio...") : t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

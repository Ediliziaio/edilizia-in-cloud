import { lazy, Suspense, useRef, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { numeroEditor } from "@/lib/computo/editorNativo";
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import { misuraStrutturaleBloccata, type ScelteVoce } from "@/lib/planimetrie/completaVoceStudio";
import { oggiIso } from "@/lib/planimetrie/dataPrezzi";
import { fonteDaConfermare } from "@/lib/planimetrie/prezziProposti";
import type { RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import type { PrezzoVocePlanimetria } from "../../../shared/planimetrie/modello";

const Listino = lazy(() => import("@/components/ristrutturazione/ComputoEditor/AddVocePicker"));
const richieste = { kg: "Massa rilevata", l: "Volume in litri rilevato", m: "Lunghezza rilevata", "m²": "Superficie rilevata", "m³": "Volume rilevato", cad: "Numero di elementi verificati", "a corpo": "Quantità a corpo verificata" };

export function CompletaVoceStudioDialog({ riga, editor, puoPrezzo, onClose, onSalva, onVerifica }: {
  riga: RigaStudio; editor?: string; puoPrezzo: boolean; onClose: () => void; onVerifica?: () => void;
  onSalva: (scelte: ScelteVoce) => Promise<void>;
}) {
  const t=useT();
  const [quantita, setQuantita] = useState("");
  const [motivo, setMotivo] = useState("");
  const [prezzo, setPrezzo] = useState("");
  const [listino, setListino] = useState(false);
  const [voce, setVoce] = useState<PrezzoVocePlanimetria>();
  const [errore, setErrore] = useState("");
  const [occupato, setOccupato] = useState(false);
  const [annullaMisura, setAnnullaMisura] = useState(false);
  const invio = useRef(false);
  const bloccata = misuraStrutturaleBloccata(riga);
  async function salva() {
    if (invio.current) return;
    setErrore("");
    const scelte: ScelteVoce = {};
    if (annullaMisura) scelte.misura = null;
    else if (quantita.trim() || motivo.trim()) {
      const valore = numeroEditor(quantita);
      if (valore === null || valore < 0 || riga.unita === "cad" && !Number.isSafeInteger(valore) || !motivo.trim())
        return setErrore("Indica la quantità rilevata e come l’hai verificata.");
      scelte.misura = { quantita: valore, motivo: motivo.trim() };
    }
    if (puoPrezzo && voce) scelte.prezzo = voce;
    else if (puoPrezzo && prezzo.trim()) {
      const valore = numeroEditor(prezzo);
      if (valore === null || valore < 0) return setErrore("Inserisci un prezzo unitario valido.");
      scelte.prezzo = { importo: valore, unita: riga.unita, fonte: "Prezzo inserito", tariffa: "", data: oggiIso() };
    }
    if (!Object.keys(scelte).length) return setErrore("Inserisci una misura o scegli un prezzo.");
    invio.current = true;
    setOccupato(true);
    try { await onSalva(scelte); onClose(); }
    catch (e) { setErrore(e instanceof Error ? e.message : "Versione non salvata."); }
    finally { setOccupato(false); invio.current = false; }
  }
  return <Dialog open onOpenChange={open => { if (!open && !invio.current) onClose(); }}>
    <DialogContent className="max-h-[88vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{riga.descrizione}</DialogTitle><DialogDescription>{riga.piano} · {riga.fase} · {riga.gruppo}</DialogDescription></DialogHeader>
      <div className="space-y-2 text-sm"><p>{riga.criterio}</p>
        {riga.riferimento && <p>Riferimento in pianta · {riga.riferimento.tipo} {riga.riferimento.id}</p>}
        {riga.quantitaIndicativa !== undefined && <p>Lettura grafica indicativa · {riga.quantitaIndicativa.toLocaleString("it-IT")} {riga.unita}</p>}
        {riga.quantita !== null && <p>{riga.misuraConfermata ? "Misura confermata" : riga.stimata ? "Stima di progetto" : "Misura di progetto"} · {riga.quantita.toLocaleString("it-IT")} {riga.unita}</p>}
        {editor && <Link to={editor} className="font-medium text-primary underline">Verifica nell’editor</Link>}
      </div>
      {bloccata ? <div className="rounded-md border p-3 text-sm">{riga.id.startsWith("opera-") ? t("Completa i dati e i riscontri nella scheda dell’intervento edilizio.") : t("È richiesto il riscontro tecnico della parete.")}
        {!riga.id.startsWith("opera-") && onVerifica && <Button size="sm" variant="link" onClick={onVerifica}>Apri il fascicolo</Button>}</div> :
        <fieldset disabled={occupato} className="space-y-3 border-t pt-3">
          {(riga.misuraConfermata || riga.riscontroScaduto) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={annullaMisura} onChange={e => setAnnullaMisura(e.target.checked)} />Ripristina quantità di progetto</label>}
          {!annullaMisura && <><label className="block text-sm">{richieste[riga.unita]} ({riga.unita})<Input value={quantita} inputMode="decimal" onChange={e => setQuantita(e.target.value)} /></label>
            <label className="block text-sm">Fonte e motivo della misura<Input value={motivo} maxLength={500} placeholder="Es. rilievo in cantiere, parete lato ingresso" onChange={e => setMotivo(e.target.value)} /></label></>}
        </fieldset>}
      {puoPrezzo && <fieldset disabled={occupato} className="space-y-2 border-t pt-3">
        {riga.prezzo && <p className="text-sm">{fonteDaConfermare(riga.prezzo.fonte) ? t("Prezzo proposto") : t("Prezzo assegnato")} · {riga.prezzo.importo.toLocaleString("it-IT")} €/{riga.unita} · {riga.prezzo.fonte}</p>}
        <label className="block text-sm">Prezzo per questa proposta (€/{riga.unita})<Input value={prezzo} inputMode="decimal" onChange={e => { setPrezzo(e.target.value); setVoce(undefined); }} /></label>
        {voce && <p className="text-xs">{voce.fonte} · {voce.tariffa}</p>}
        <Button type="button" variant="outline" size="sm" onClick={() => setListino(true)}>Scegli dal listino</Button>
      </fieldset>}
      {listino && <Suspense fallback={<p role="status">Apertura listino…</p>}><Listino open unitaPrezzo={riga.unita} onOpenChange={setListino} onPick={voci => {
        const v = voci[0];
        if (voci.length !== 1 || !unitaCompatibili(v.sourceUnit?.trim() || v.unita_originale, riga.unita) || !Number.isFinite(v.prezzo_unitario) || v.prezzo_unitario <= 0) {
          setErrore("Scegli una voce quotata nella stessa unità della lavorazione."); setListino(false); return false;
        }
        setVoce({ importo: v.prezzo_unitario, unita: riga.unita, fonte: (v.fonte?.trim() || "Listino").slice(0,300), tariffa: (v.codice_tariffa || "").slice(0,120), data: oggiIso() });
        setPrezzo(String(v.prezzo_unitario)); setListino(false); setErrore("");
      }} /></Suspense>}
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      <DialogFooter><Button variant="outline" disabled={occupato} onClick={onClose}>Chiudi</Button><Button disabled={occupato || bloccata && !puoPrezzo} onClick={() => void salva()}>{editor?"Salva nuova versione":"Conferma nella stanza"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

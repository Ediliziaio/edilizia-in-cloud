import { costoUnitario, fornitureOfferta, type Costi } from "@/lib/planimetrie/filiera";
import { RichiestaMaterialiPianta, type FonteRichiestaPianta } from "./RichiestaMaterialiPianta";
import { SimulazioneMargine } from "./SimulazioneMargine";
import { BudgetOfferta } from "./BudgetOfferta";
/**
 * «Crea il preventivo» dal prima e dopo: i lavori della pianta diventano righe di un preventivo
 * nuovo in bozza, stanza per stanza. Prima si vedono e si correggono i prezzi (quelli della pianta
 * sono di mercato) e l'IVA; poi il preventivo nasce con gli stessi passi del QuoteBuilder e la
 * pianta resta collegata.
 */
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { chiaviPlanimetrie } from "@/lib/planimetrie/archivio";
import type { RiepilogoLavori } from "@/lib/planimetrie/primaEDopo";
import { fonteDaConfermare } from "@/lib/planimetrie/prezziProposti";
import { gruppiOfferta, importoRigaPianta, leggiPrezzoEuro, itemsPreventivo, righeDaLavori, totaleRighe, type RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  aperto: boolean;
  onChiudi: () => void;
  lavori?: RiepilogoLavori;
  daVariante?: RigaProposta[];
  varianteId?: string;
  limite?: number | null;
  parziale?: boolean;
  acquisti?: FonteRichiestaPianta;
  fabbisogno?: React.ReactNode;
  mostraMargini?: boolean;
  titolo: string;
  planimetriaId: string;
  versione: number;
  /** Il cliente della pianta, se c'è: il preventivo nasce già suo. */
  contactId?: string | null;
}

const euro = (v: number) => v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 2 });

type Tentativo = { id: string; azienda: string; pianta: string; versione: number; utente: string };

// Mantieni l’identificativo del tentativo e l'IVA tra due aperture. I campi di
// modifica ripartono invece dai dati correnti della pianta a ogni apertura.
export function PreventivoDaPiantaDialog(props: Props) {
  const [bozza, setBozza] = useState<Tentativo>();
  const [iva, setIva] = useState("10");
  return props.aperto ? <OffertaPianta {...props} bozza={bozza} setBozza={setBozza} iva={iva} setIva={setIva} /> : null;
}

function OffertaPianta({ bozza, setBozza, iva, setIva, aperto, onChiudi, lavori, daVariante, varianteId, limite, parziale, acquisti, fabbisogno, mostraMargini, titolo, planimetriaId, versione, contactId }: Props & {
  bozza?: Tentativo;
  setBozza: (valore: Tentativo | undefined) => void;
  iva: string;
  setIva: (valore: string) => void;
}) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const iniziali = useMemo(() => daVariante ?? (lavori ? righeDaLavori(lavori) : []), [lavori, daVariante]);
  const [righe, setRighe] = useState<RigaProposta[]>(iniziali);
  const [costi, imposta]=useState<Costi>({});
  const [salvaCosti, conserva]=useState(false);
  const conCosti=mostraMargini && salvaCosti;
  const selezionate=righe.filter(r=>r.inclusa && r.quantita>0);
  const incompleto=conCosti && selezionate.some(r=>costoUnitario(costi,r.chiave)===null);
  const {materiali,locali}=fornitureOfferta(righe);
  const [nome, setNome] = useState(`Lavori — ${titolo}`);
  const [origine] = useState(iniziali);
  const [inputPrezzi, setInputPrezzi] = useState<Record<string,string>>({});
  const [soloMancanti,filtra]=useState(false);
  const [inCorso, setInCorso] = useState(false);
  const cambiato = origine !== iniziali && JSON.stringify(origine) !== JSON.stringify(iniziali);

  const cambia = (chiave: string, campi: Partial<RigaProposta>) => setRighe((rs) => rs.map((r) => (r.chiave === chiave ? { ...r, ...campi } : r)));
  const gruppi = useMemo(() => gruppiOfferta(righe), [righe]);
  const imponibile = totaleRighe(righe);
  const mancanti=righe.filter(r=>!(r.prezzo>0));
  const daConfermare=righe.filter(r=>r.inclusa&&fonteDaConfermare(r.fonte)).length;
  const incluse=righe.filter(r=>r.inclusa&&r.quantita>0).length;
  // Mantieni visibile il campo in modifica anche dopo la prima cifra valida.
  const [inModifica,modifica]=useState<string>();
  const visibili=soloMancanti?righe.filter(r=>!(r.prezzo>0)||r.chiave===inModifica):righe;
  const senzaMisura = righe.some(r => r.inclusa && !(Number.isFinite(r.quantita) && r.quantita > 0));
  const errate = righe.some(r => r.inclusa && (r.prezzo <= 0 || !Number.isFinite(r.prezzo)));
  const occupato = useRef(false);
  const riprendi = bozza && bozza.utente === user?.id && bozza.versione === versione && bozza.azienda === effectiveCompany?.id && bozza.pianta === planimetriaId ? bozza : null;

  const crea = async () => {
    const companyId = effectiveCompany?.id;
    if (!companyId || !user?.id || cambiato || senzaMisura || errate || incompleto || occupato.current) return;
    const items = itemsPreventivo(righe, Number(iva)).map((item,i)=>({
      ...item,origine_pianta:{chiave:selezionate[i].chiave,gruppo:selezionate[i].gruppoId??null,variante:varianteId??null},
    }));
    if(conCosti) items.forEach((v,i)=>{v.prezzo_acquisto=costoUnitario(costi,selezionate[i].chiave)??0;});
    if (!items.length) { toast.error(tr("Nessuna riga da mettere nel preventivo.")); return; }
    occupato.current = true;
    setInCorso(true);
    try {
      const id = riprendi?.id ?? crypto.randomUUID();
      setBozza({ id, azienda: companyId, pianta: planimetriaId, versione, utente: user.id });
      const { data, error } = await supabase.rpc("planimetria_crea_preventivo", {
        p_company_id: companyId, p_pianta_id: planimetriaId, p_versione: versione,
        p_quote_id: id, p_titolo: nome.trim() || `Lavori — ${titolo}`,
        p_contatto: contactId ?? null, p_items: items,
      });
      if (error || !data || typeof data !== "object" || Array.isArray(data) || data.id !== id) {
        if (error?.code === "PT409" || error?.code === "22023") {
          setBozza(undefined);
          throw new Error(error.message);
        }
        throw new Error(tr("Salvataggio non confermato. Riprova per verificare la bozza."));
      }
      setBozza(undefined);
      const collegato = data.collegato === true;
      void queryClient.invalidateQueries({ predicate: q => String(q.queryKey[0]).startsWith("unified-prev") });
      void queryClient.invalidateQueries({ queryKey: ["quotes"] });
      void queryClient.invalidateQueries({ queryKey: chiaviPlanimetrie.tutte });
      if (data.recuperato) toast.warning(tr("Bozza già salvata. Verifica le righe prima di modificarla."));
      else if (!collegato) toast.warning(tr("Preventivo creato. Collegamento alla pianta non confermato. Verifica eventuali associazioni esistenti."));
      else toast.success(tr("Preventivo creato dalla pianta"), { description: tr("{n} righe, {imponibile} + IVA.", { n: items.length, imponibile: euro(imponibile) }) });
      onChiudi();
      // «modifica» lo apre nel preventivatore nuovo, mai nel classico.
      navigate(`/azienda/marketing/preventivi/${id}/modifica`);
    } catch (e) {
      toast.error(tr("Operazione non completata"), { description: messaggioErrore(e) });
    } finally {
      occupato.current = false;
      setInCorso(false);
    }
  };

  return (
    <Dialog open={aperto} onOpenChange={(v) => { if (!v && !inCorso) onChiudi(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{tr("Crea il preventivo dalla pianta")}</DialogTitle>
          <DialogDescription>{daVariante ? tr("Voci della variante salvata. I prezzi modificati qui valgono solo per questa offerta. Controlla le quantità stimate prima di procedere.") : tr("Una riga per ogni lavoro, stanza per stanza. I prezzi includono le stime di mercato e le tariffe salvate per i pavimenti. Controlla le voci escluse e gli importi prima di procedere.")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <div className="space-y-1">
            <Label htmlFor="prev-nome" className="text-xs">{tr("Titolo")}</Label>
            <Input id="prev-nome" disabled={inCorso} value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">IVA</Label>
            <Select value={iva} onValueChange={setIva}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="10">{tr("10% (ristrutturazione)")}</SelectItem>
                <SelectItem value="22">22%</SelectItem>
                <SelectItem value="4">{tr("4% (prima casa, nuova costruzione)")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {cambiato && <p role="alert">{tr("Il progetto è cambiato. Le tue modifiche sono ancora visibili. Riapri il preventivo per caricare le nuove quantità.")}</p>}
        {riprendi && !inCorso && <p role="status">{tr("Salvataggio non confermato. Riprova per verificare la bozza.")}</p>}
        {gruppi.length > 1 && <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{tr("Riepilogo per ambiente")} · {gruppi.length}</summary>
          <div className="mt-2 max-h-52 divide-y overflow-auto">
            {gruppi.map(g => <label key={g.id} className="flex items-center gap-3 py-2">
              <Checkbox disabled={inCorso} aria-label={g.nome}
                checked={g.incluse === g.voci.length ? true : g.incluse ? "indeterminate" : false}
                onCheckedChange={v => setRighe(rs => rs.map(r => (r.gruppoId ?? r.stanza) === g.id
                  ? { ...r, inclusa: v === true } : r))}/>
              <span className="min-w-0 flex-1 break-words">{g.nome}
                <span className="block text-xs text-muted-foreground">{tr("Voci incluse")} {g.incluse}/{g.voci.length}
                  {g.mancanti > 0 && <> · {tr("Da quotare")} {g.mancanti}</>}
                </span>
              </span>
              <strong className="tabular-nums">{euro(g.totale)}</strong>
            </label>)}
          </div>
        </details>}
        {senzaMisura && <p role="alert" className="text-sm text-destructive">{tr("Deseleziona le voci senza una quantità positiva o correggi le misure nella pianta.")}</p>}
        {errate && <p role="alert" className="text-sm text-destructive">{tr("Inserisci un prezzo positivo per ogni voce inclusa o deselezionala.")}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span aria-live="polite">{tr("Voci incluse")} {incluse}/{righe.length} · {tr("Da quotare")} {mancanti.length}</span>
          <Button size="sm" type="button" variant="outline" aria-pressed={soloMancanti} disabled={inCorso||(!soloMancanti&&!mancanti.length)} onClick={()=>filtra(v=>!v)}>{soloMancanti?tr("Mostra tutte"):tr("Solo senza prezzo")}</Button>
        </div>
        {!!daConfermare && <p role="status" className="text-xs text-orange-800 dark:text-orange-200">{tr(daConfermare===1 ? "1 prezzo è proposto da noi: controllalo prima di mandare l’offerta." : "{n} prezzi sono proposti da noi: controllali prima di mandare l’offerta.", { n: daConfermare })}</p>}
        {incluse<righe.length && <p className="text-xs text-muted-foreground">{tr("Le voci non selezionate sono escluse dal totale. Inserendo un prezzo positivo la voce viene selezionata.")}</p>}
        <div className="max-h-[50vh] overflow-y-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr><th className="p-2" /><th className="p-2 text-left">{tr("Lavoro")}</th><th className="p-2 text-right">{tr("Quantità")}</th><th className="p-2 text-right">{tr("Prezzo")}</th><th className="p-2 text-right">{tr("Importo")}</th></tr>
            </thead>
            <tbody>
              {visibili.map((r) => (
                <tr key={r.chiave} className={`border-t ${r.inclusa ? "" : "opacity-50"}`}>
                  <td className="p-2"><Checkbox disabled={inCorso} checked={r.inclusa} onCheckedChange={(v) => cambia(r.chiave, { inclusa: !!v })} aria-label={tr("Nel preventivo")} /></td>
                  <td className="p-2"><span className="font-medium">{r.stanza}</span> — {r.nome}{r.stimata && <span className="block text-orange-700">{tr("Quantità stimata")}</span>}{fonteDaConfermare(r.fonte) && <span className="block text-orange-700">{r.fonte}</span>}</td>
                  <td className="whitespace-nowrap p-2 text-right tabular-nums">{r.quantita.toLocaleString(intlCampo())} {r.unita}</td>
                  <td className="p-2 text-right">
                    <Input className="ml-auto h-7 w-24 text-right text-xs" inputMode="decimal" aria-label={tr("Prezzo") + " · " + r.nome}
                      aria-invalid={r.inclusa && r.prezzo <= 0} disabled={inCorso}
                      onFocus={()=>modifica(r.chiave)} onBlur={()=>modifica(undefined)}
                      value={inputPrezzi[r.chiave] ?? (r.prezzo ? String(r.prezzo).replace(".", ",") : "")} placeholder={tr("Da definire")}
                      onChange={(e) => {
                        const testo=e.target.value;
                        setInputPrezzi(valori=>({...valori,[r.chiave]:testo}));
                        const v=leggiPrezzoEuro(testo) ?? 0;
                        // Un prezzo scritto a mano è deciso: la fonte proposta non vale più.
                        cambia(r.chiave,{prezzo:v,inclusa:r.inclusa || v>0,fonte:undefined});
                      }} />
                  </td>
                  <td className="whitespace-nowrap p-2 text-right tabular-nums">{r.prezzo>0?euro(importoRigaPianta(r)):tr("Da quotare")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-right text-sm">{tr("Imponibile")} <span className="font-semibold">{euro(imponibile)}</span> · IVA {iva}% {euro(imponibile * Number(iva) / 100)} · <span className="font-semibold">{tr("Totale {valore}", { valore: euro(imponibile * (1 + Number(iva) / 100)) })}</span></p>
        {daVariante && <p className="text-right text-xs" role="status">{tr("Imponibile iniziale")} {euro(totaleRighe(iniziali))} · {tr("Differenza")} {euro((Math.round(imponibile*100)-Math.round(totaleRighe(iniziali)*100))/100)}</p>}
        {!!limite && <BudgetOfferta limite={limite} importo={imponibile} incompleto={!!parziale || incluse<righe.length || errate}/>}
        {aperto && mostraMargini && <fieldset disabled={inCorso} className="min-w-0">
          <SimulazioneMargine righe={righe} costi={costi} imposta={imposta} salva={salvaCosti} conserva={conserva}
            applica={rs=>{setRighe(rs);setInputPrezzi({});filtra(false);}}/>
        </fieldset>}
        {acquisti && fabbisogno && !materiali.length && !cambiato && !inCorso && !riprendi && <details className="space-y-2 rounded-lg border p-3 text-xs">
          <summary className="cursor-pointer">Nessuna fornitura esplicita · verifica il fabbisogno della pianta</summary>
          <p>Stima indipendente dalle righe incluse nel preventivo. Seleziona stanze e lavorazioni, controlla sfridi, scorte e acquisti già effettuati. La richiesta resta in bozza separata.</p>
          {fabbisogno}
        </details>}
        {acquisti && materiali.length>0 && !cambiato && !inCorso && !riprendi && <div className="space-y-2 rounded-lg border p-3 text-xs">
          <p>Forniture incluse con ambiente · {materiali.length}. Solo materiali, senza prezzi né posa. La richiesta resta in bozza separata anche se annulli il preventivo.</p>
          <RichiestaMaterialiPianta rimani fonte={acquisti} righe={materiali} locali={locali}/>
        </div>}
        <DialogFooter>
          <Button variant="outline" onClick={onChiudi} disabled={inCorso}>{tr("Annulla")}</Button>
          <Button onClick={crea} disabled={inCorso || cambiato || senzaMisura || errate || incompleto || imponibile <= 0}>{inCorso && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{riprendi ? tr("Riprova salvataggio") : tr("Crea il preventivo")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

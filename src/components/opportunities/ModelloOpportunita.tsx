import { UniformSelect } from "@/components/ui/uniform-select";
import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {regolaCampo} from "./regolePopup";
import type { Campo } from "@/lib/custom-fields/anagrafica";

const modelli: Record<string, string[]> = {
  Fotovoltaico: [
    "Potenza prevista (kWp)",
    "Capacità di accumulo (kWh)",
    "Consumo annuo (kWh)",
    "Orientamento falda",
    "Impianto esistente",
    "Potenza esistente (kWp)",
  ],
  Divani: [
    "Modello",
    "Larghezza (cm)",
    "Rivestimento",
    "Chaise longue",
    "Ritiro usato",
  ],
  Ristrutturazioni: [
    "Superficie (m²)",
    "Locali interessati",
    "Piano",
    "Inizio richiesto",
  ],
  Serramenti: ["Numero aperture", "Materiale infissi", "Tipo vetro", "Oscuranti", "Smaltimento vecchi infissi"],
  Cucine: ["Composizione","Lunghezza (cm)","Piano di lavoro","Elettrodomestici inclusi"],
  Impianti: ["Tipo di impianto","Superficie (m²)","Potenza richiesta (kW)","Intervento richiesto"],
  Coperture: [
    "Tipo di copertura",
    "Superficie (m²)",
    "Accesso mezzi",
    "Ponteggio necessario",
  ],
};
const opzioni: Record<string, string[]> = {
  "Quando chiamare": [
    "Mattina",
    "Pausa pranzo",
    "Pomeriggio",
    "Sera",
    "Nessuna preferenza",
  ],
  "Materiale infissi": ["PVC","Legno","Alluminio","Legno e alluminio"],
  "Tipo vetro": ["Doppio","Triplo","Da definire"],
  "Smaltimento vecchi infissi": ["Sì","No"],
  "Elettrodomestici inclusi": ["Sì","No"],
  "Intervento richiesto": ["Nuova installazione","Sostituzione","Manutenzione"],
  "Chaise longue": ["A destra", "A sinistra", "Assente"],
  "Impianto esistente": ["Sì", "No"],
  "Ponteggio necessario": ["Sì", "No"],
  "Ritiro usato": ["Sì", "No"],
};
export function ModelloOpportunita({
  azienda,
  campi,
  fasi,
  chiudi,
  pipeline,
}: {
  azienda: string;
  pipeline: string;
  campi: (Campo & { position?: number })[];
  fasi: { id: string; name: string }[];
  chiudi: () => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const [modello, setModello] = useState(()=>Object.keys(modelli).find(m=>campi.some(c=>regolaCampo(c).modello===m && (!regolaCampo(c).pipeline || regolaCampo(c).pipeline===pipeline))) || "Fotovoltaico");
  const [scelti, setScelti] = useState<string[]>([]);
  const [nuovo, setNuovo] = useState("");
  const [limita, setLimita] = useState(false);
  const [fase, setFase] = useState("");
  const [esistente, setEsistente] = useState("");
  const campo=campi.find(c=>c.id===esistente);
  const [ordine,setOrdine]=useState("");
  const [nascosto,setNascosto]=useState(false);
  const [padre,setPadre]=useState("");
  const [risposta,setRisposta]=useState("");
  const candidati=campi.filter(c=>c.id!==esistente && c.options?.length && !regolaCampo(c).dipendeDa &&
    !regolaCampo(c).nascostoPopup && (!regolaCampo(c).pipeline || regolaCampo(c).pipeline===pipeline));
  function scegliCampo(id:string){
    const c=campi.find(v=>v.id===id);
    const r=c && regolaCampo(c);
    setEsistente(id); setScelti([]);setNuovo("");setErrore("");
    setOrdine(String(r?.ordinePopup ?? c?.position ?? ""));setNascosto(!!r?.nascostoPopup);
    setFase(r?.obbligatorioIn || "");setLimita(!!r?.pipeline);
    setPadre(r?.dipendeDa || "");setRisposta(r?.valoreCondizione || (r?.dipendeDa?"Sì":""));
  }
  const [errore, setErrore] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const esiste = (nome: string) =>
    campi.some((c) => c.name.trim().toLowerCase() === nome.toLowerCase());
  const elenco = ["Quando chiamare", "Indirizzo", ...modelli[modello]];
  async function aggiungi() {
    if (lock.current) return;
    const nomi = [...scelti, ...(nuovo.trim() ? [nuovo.trim()] : [])];
    if (ordine && (!Number.isInteger(Number(ordine)) || Number(ordine)<0 || Number(ordine)>9999)) {
      setErrore(t("Indica una posizione da 0 a 9999."));return;
    }
    if(padre && !candidati.find(c=>c.name===padre)?.options?.includes(risposta)){
      setErrore(t("Scegli una risposta valida per la condizione."));return;
    }
    if (!campo && (
      !nomi.length ||
      nomi.some(esiste) ||
      new Set(nomi.map((n) => n.toLowerCase())).size !== nomi.length
    )) {
      setErrore(t("Scegli almeno un campo nuovo senza duplicati."));
      return;
    }
    const base = Math.max(0, ...campi.map((c) => c.position ?? 0));
    lock.current = true;
    setBusy(true);
    try {
      if(campo){
        const meta={...(campo.anagrafica as Record<string,unknown> ?? {}),
          ordinePopup:ordine?Number(ordine):undefined,
          obbligatorioIn:fase || undefined,
          nascostoPopup:!campo.is_required && nascosto,
          pipeline:!campo.is_required && limita?pipeline:undefined,
          dipendeDa:!campo.is_required && padre?padre:undefined,
          valoreCondizione:!campo.is_required && padre?risposta:undefined};
        const {error}=await supabase.from("marketing_custom_fields").update({anagrafica:meta})
          .eq("company_id",azienda).eq("object_type","opportunity").eq("id",campo.id).select("id").single();
        if(error)throw error;
      }else{
      const { data, error } = await supabase
        .from("marketing_custom_fields")
        .insert(
          nomi.map((name, i) => ({
            company_id: azienda,
            object_type: "opportunity",
            section: "opportunity_details",
            position: base + i + 1,
            name,
            field_type: name==="Numero aperture" ? "number" : opzioni[name]
              ? "select"
              : /\((cm|m²|kWh|kWp|kW)\)$/.test(name)
                ? "number"
                : "text",
            options: opzioni[name] ?? null,
            anagrafica: {
              ...(ordine ? { ordinePopup:Number(ordine)+i } : {}),
              ...(padre ? {dipendeDa:padre,valoreCondizione:risposta} : {}),
              ...(limita && pipeline ? { pipeline } : {}),
              ...(modelli[modello].includes(name) ? { modello } : {}),
              ...(fase ? { obbligatorioIn: fase } : {}),
              ...(!padre && name === "Potenza esistente (kWp)" &&
              nomi.includes("Impianto esistente")
                ? { dipendeDa: "Impianto esistente" }
                : {}),
            },
          })),
        )
        .select("id");
      if (error || data.length !== nomi.length) throw Error();
      }
      await client.invalidateQueries({
        queryKey: queryKeys.customFields.byType(azienda, "opportunity"),
      });
      chiudi();
    } catch {
      setErrore(
        t(
          "Salvataggio non confermato. Verifica i campi aziendali prima di riprovare.",
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !lock.current) chiudi();
      }}
    >
      <DialogContent className="sm:max-w-xl max-h-[95dvh] overflow-y-auto">
        <DialogTitle>{t("Campi dell’azienda")}</DialogTitle>
        <DialogDescription>
          {t(
            "Configura le domande per questa azienda. Le regole di visibilità riguardano il popup e conservano i dati inseriti.",
          )}
        </DialogDescription>
        <fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm">{t("Campo da configurare")}
            <UniformSelect className="w-full border rounded-md h-10 px-2 bg-background" value={esistente} onChange={e=>scegliCampo(e.target.value)}>
              <option value="">{t("Aggiungi nuove domande")}</option>
              {campi.filter(c=>!regolaCampo(c).pipeline || regolaCampo(c).pipeline===pipeline).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </UniformSelect>
          </label>
          {!campo && <>
          <label className="block text-sm">
            {t("Modello di settore")}
            <UniformSelect
              className="w-full border rounded-md h-10 px-2 bg-background"
              value={modello}
              onChange={(e) => {
                setModello(e.target.value);
                setScelti([]);
              }}
            >
              {Object.keys(modelli).map((m) => (
                <option key={m}>{m}</option>
              ))}
            </UniformSelect>
          </label>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span>{scelti.length} {t("campi selezionati")}</span>
            <Button type="button" variant="outline" size="sm" onClick={()=>setScelti(scelti.length?[]:modelli[modello].filter(n=>!esiste(n)))}>
              {t(scelti.length?"Deseleziona":"Seleziona modello")}
            </Button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {elenco.map((n) => (
              <label key={n} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={esiste(n)}
                  checked={esiste(n) || scelti.includes(n)}
                  onChange={(e) =>
                    setScelti(
                      e.target.checked
                        ? [...scelti, n]
                        : scelti.filter((v) => v !== n),
                    )
                  }
                />
                {n}
                {esiste(n) && " ✓"}
              </label>
            ))}
          </div>
          {scelti.includes("Impianto esistente") &&
            scelti.includes("Potenza esistente (kWp)") && (
              <p className="text-xs text-muted-foreground">
                {t("La potenza esistente compare solo se la risposta è Sì.")}
              </p>
            )}
          <label className="block text-sm">
            {t("Campo di testo personalizzato")}
            <Input
              maxLength={70}
              value={nuovo}
              onChange={(e) => setNuovo(e.target.value)}
            />
          </label>
          </>}
          <label className="block text-sm">{t("Posizione nel gruppo")}
            <Input type="number" min={0} max={9999} value={ordine} placeholder={t("Automatica")} onChange={e=>setOrdine(e.target.value)}/>
          </label>
          {campo && !campo.is_required && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={nascosto} onChange={e=>setNascosto(e.target.checked)}/>{t("Nascondi nel popup")}</label>}
          {!campo?.is_required && !nascosto && candidati.length>0 && <div className="grid gap-2 sm:grid-cols-2 text-sm">
            <label>{t("Mostra in base a")}
              <UniformSelect className="w-full border rounded-md h-10 px-2 bg-background" value={padre} onChange={e=>{setPadre(e.target.value);setRisposta("")}}>
                <option value="">{t("Sempre")}</option>
                {candidati.map(c=><option key={c.id} value={c.name}>{c.name}</option>)}
              </UniformSelect>
            </label>
            {padre && <label>{t("Se la risposta è")}
              <UniformSelect className="w-full border rounded-md h-10 px-2 bg-background" value={risposta} onChange={e=>setRisposta(e.target.value)}>
                <option value="">{t("Scegli")}</option>
                {candidati.find(c=>c.name===padre)?.options?.map(v=><option key={v}>{v}</option>)}
              </UniformSelect>
            </label>}
          </div>}
          {!campo?.is_required && pipeline && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={limita}
                onChange={(e) => setLimita(e.target.checked)}
              />
              {t("Mostra nel popup solo per questa sequenza")}
            </label>
          )}
          {campo?.is_required ? <p>{t("Campo obbligatorio per l’azienda")}</p> : <label className="block text-sm">
            {t("Obbligatorio nella fase")}
            <UniformSelect
              value={fase}
              onChange={(e) => setFase(e.target.value)}
              className="w-full border rounded-md h-10 px-2 bg-background"
            >
              <option value="">{t("Facoltativi")}</option>
              {fasi.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </UniformSelect>
          </label>}
        </fieldset>
        {errore && <p role="alert">{errore}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={chiudi} disabled={busy}>
            {t("Annulla")}
          </Button>
          <Button disabled={busy} onClick={aggiungi}>
            {t(campo?"Salva regole":"Aggiungi all’azienda")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

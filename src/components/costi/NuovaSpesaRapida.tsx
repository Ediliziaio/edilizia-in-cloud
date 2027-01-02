import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { Building2, Camera, CarFront, HardHat, Loader2, X } from "lucide-react";
import { ScannerScontrino } from "@/components/campo/ScannerScontrino";
import { useScannerScontrino } from "@/lib/campo/useScannerScontrino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro, leggiImporto, TIPI_SPESA } from "@/lib/campo/spese";
import { nuovaSpesa, preparaSpesa, type SpesaRapida } from "@/lib/costi/speseRicevute";
import { salvaSpesaRapida, SpesaSimile } from "@/lib/costi/salvaSpesaRapida";

export type OpzioneSpesa = { id: string; nome: string };
export type EsitoSpesa = { id: string; personale: boolean; data: string; allegatoMancante: boolean };
type Props = {
  company: string; user: string; commesse: OpzioneSpesa[]; mezzi: OpzioneSpesa[];
  allegati: boolean; personale: boolean; chiudi: () => void; salvata: (esito: EsitoSpesa) => void;
};

function Anteprima({ file }: { file: File }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const src = URL.createObjectURL(file);
    if (img.current) img.current.src = src;
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <img className="sr-foto" ref={img} alt={file.name} />;
}

export function NuovaSpesaRapida({ company, user, commesse, mezzi, allegati, personale, chiudi, salvata }: Props) {
  const t = useT();
  const oggi = format(new Date(), "yyyy-MM-dd");
  const [f, cambia] = useState(() => nuovaSpesa(oggi));
  const manuali = useRef(new Set<keyof SpesaRapida>());
  function scrivi<K extends keyof SpesaRapida>(k: K, v: SpesaRapida[K]) {
    manuali.current.add(k);
    cambia(old => ({ ...old, [k]: v }));
  }
  const scanner = useScannerScontrino(oggi, dati => {
    const m = manuali.current;
    cambia(old => ({
      ...old,
      nome: m.has("nome") ? old.nome : dati?.esercente ?? "",
      data: m.has("data") ? old.data : dati?.giorno ?? oggi,
      tipo: m.has("tipo") ? old.tipo : dati?.tipo ?? "",
      totale: m.has("totale") ? old.totale : dati?.importo ? dati.importo.toFixed(2).replace(".", ",") : "",
    }));
  });
  const { foto, lettura } = scanner;
  const tentativo = useRef<{ id: string; chiave: string; foto: File | null } | null>(null);
  const [simile, segnaSimile] = useState<{ chiave: string; foto: File | null } | null>(null);
  const conferma = simile?.chiave === JSON.stringify(f) && simile.foto === foto;
  const [errore, avvisa] = useState("");
  const invio = useMutation({
    mutationFn: async () => {
      const chiave = JSON.stringify(f);
      if (!tentativo.current || tentativo.current.chiave !== chiave || tentativo.current.foto !== foto)
        tentativo.current = { id: crypto.randomUUID(), chiave, foto };
      const { id } = tentativo.current;
      const spesa = preparaSpesa(f, oggi, company, user, id);
      if ((spesa.tipo === "richiesta" && !personale) || (foto && !allegati && spesa.tipo === "costo"))
        throw Error("Permessi insufficienti per questa operazione");
      if (f.destinazione === "commessa" && !commesse.some(c => c.id === f.ordine)) throw Error("Commessa non disponibile");
      if (f.destinazione === "mezzo" && !mezzi.some(m => m.id === f.mezzo)) throw Error("Mezzo non disponibile");
      return { id, data: f.data, personale: spesa.tipo === "richiesta", ...await salvaSpesaRapida(spesa, foto, conferma) };
    },
    onSuccess: salvata,
    onError: e => {
      if (e instanceof SpesaSimile) segnaSimile({ chiave: JSON.stringify(f), foto });
      else avvisa(t(e.message));
    },
  });
  const importo = leggiImporto(f.totale);
  const personaleScelto = f.pagamento === "personale";
  const scelte = f.destinazione === "commessa" ? commesse : mezzi;
  const target = f.destinazione === "commessa" ? "ordine" : "mezzo";
  const stato = { no: "", leggo: "Leggo lo scontrino…", letto: "Totale letto. Controlla i dati.", non_letto: "Inserisci il totale a mano. La foto resta allegata." };
  return <div className="sr-scheda">
    <div className="sr-testa"><h2>{t("Nuova spesa")}</h2><button type="button" disabled={invio.isPending} onClick={chiudi} className="sr-btn"><X size={16}/>{t("Annulla")}</button></div>
    <p>{t("Solo spese già pagate senza fattura. Per una bolla usa Bolle / DDT.")}</p>
    <fieldset disabled={invio.isPending} className="sr-modulo">
      <div className="sr-col">
        {(allegati || personaleScelto) ? <>
          {foto ? <><Anteprima file={foto}/><button className="sr-btn" onClick={scanner.rimuovi}>{t("Togli la foto")}</button></> :
            <label className="sr-scatta"><Camera size={27}/>{t("Scatta foto")}
              <input className="sr-only" type="file" accept="image/*" capture="environment" onChange={e => {
                const file = e.target.files?.[0]; e.target.value = ""; if (file) void scanner.scegli(file);
              }}/>
            </label>}
          <ScannerScontrino scanner={scanner} disabled={invio.isPending}/>
          {lettura !== "no" && <p role="status">{t(stato[lettura])}</p>}
        </> : <p>{t("Inserimento manuale. Per allegare ricevute aziendali serve l’accesso agli allegati di fatturazione.")}</p>}
      </div>
      <div className="sr-col">
        <div className="sr-coppia">
          <label>{t("Totale €")}<input className="sr-importo" placeholder="0,00" inputMode="decimal" value={f.totale} onChange={e => scrivi("totale",e.target.value)}/></label>
          <label>{t("Data")}<input type="date" max={oggi} value={f.data} onChange={e => scrivi("data",e.target.value)}/></label>
        </div>
        <label>{t("Esercente o descrizione")}<input maxLength={200} value={f.nome} onChange={e => scrivi("nome",e.target.value)}/></label>
        <label>{t("Categoria")}<select value={f.tipo} onChange={e => scrivi("tipo",e.target.value as SpesaRapida["tipo"])}>
          <option value="">{t("Scegli categoria")}</option>{TIPI_SPESA.map(x => <option key={x.value} value={x.value}>{t(x.label)}</option>)}
        </select></label>
        <fieldset><legend>{t("Dove va la spesa?")}</legend><div className="sr-gruppo">
          {([["generale","Spese generali",Building2],["commessa","Commessa",HardHat],["mezzo","Automezzo",CarFront]] as const).map(([v,nome,Icona]) =>
            <button key={v} className="sr-btn" aria-pressed={f.destinazione === v} disabled={v === "commessa" && !commesse.length || v === "mezzo" && !mezzi.length}
              onClick={() => cambia(old => ({...old, destinazione:v, ordine:"", mezzo:"", pagamento:v==="mezzo" && old.pagamento==="personale" ? "" : old.pagamento}))}>
              <Icona size={17}/>{t(nome)}</button>)}
        </div></fieldset>
        {(f.destinazione === "commessa" || f.destinazione === "mezzo") && <label>{t(target === "ordine" ? "Seleziona la commessa" : "Seleziona il mezzo")}
          <select value={f[target]} onChange={e => scrivi(target,e.target.value)}><option value="">{t("Seleziona")}</option>
            {scelte.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>}
        <fieldset><legend>{t("Chi ha pagato?")}</legend><div className="sr-gruppo">
          {([["carta","Carta aziendale"],["contanti","Contanti aziendali"],["personale","Ho anticipato io"]] as const).map(([v,nome]) =>
            v === "personale" && (!personale || f.destinazione === "mezzo") ? null :
            <button className="sr-btn" key={v} aria-pressed={f.pagamento === v} onClick={() => scrivi("pagamento",v)}>{t(nome)}</button>)}
        </div></fieldset>
        {f.destinazione === "mezzo" && <p>{t("Per i mezzi sono disponibili solo pagamenti aziendali.")}</p>}
        {f.pagamento && <p className="sr-avviso">{t(personaleScelto ? "L’ufficio deve approvare l’anticipo prima del rimborso." : "Costo già pagato dall’azienda. Nessun rimborso personale.")}</p>}
        {conferma && <p role="alert">{t("Esiste già una spesa con la stessa data, descrizione e importo. Conferma solo se è un altro acquisto.")}</p>}
        {errore && <p role="alert">{errore}</p>}
        <button type="button" disabled={invio.isPending || lettura === "leggo"} className="sr-btn sr-primario" onClick={() => {avvisa("");invio.mutate();}}>
          {invio.isPending && <Loader2 className="animate-spin" size={16}/>}
          {t(conferma ? "Conferma altro acquisto" : personaleScelto ? "Richiedi rimborso" : "Registra spesa")} {importo ? euro(importo) : ""}
        </button>
      </div>
    </fieldset>
  </div>;
}

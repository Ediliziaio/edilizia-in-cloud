import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { anteprimaAOggi, chiaveLavorazione, leggiLavorazioniDelGiorno, residuoAOggi, type LavorazioneDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";

const esempi: LavorazioneDelGiorno[] = ["Massetto", "Posa pavimento", "Tinteggiatura"].map((nome, i): LavorazioneDelGiorno => ({
  livello: "sottofase", fase: i === 2 ? "Finiture" : "Pavimenti", fase_id: i === 2 ? "f2" : "f1",
  sottofase_id: String(i), lavorazione: nome, modo: "quantita", unita: "m²",
  quantita_contratto: i === 2 ? 300 : 100, quantita_fatta: [80,30,0][i], percentuale: [80,30,0][i],
  a_movimenti: true, quantita_del_giorno: null, percentuale_del_giorno: null,
  voce_computo_id: null, voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null,
}));

const perFasi = esempi.slice(0,2).map((l,i): LavorazioneDelGiorno => ({
  ...l, modo:"percentuale", quantita_contratto:null, unita:null, quantita_fatta:null,
  lavorazione: i ? "Posa" : "Preparazione del fondo",
}));

function Misure({ righe, esempio = false }: {righe: LavorazioneDelGiorno[]; esempio?: boolean}) {
  const t = useT();
  const [cerca, cercaVoce] = useState("");
  const [scritte, scrivi] = useState<Record<string,string>>(esempio ? {"sottofase:0":"20", "sottofase:1":"25"} : {});
  const visibili = righe.filter(l => (l.fase+" "+l.lavorazione).toLowerCase().includes(cerca.trim().toLowerCase()));
  const [limite, mostra] = useState(8);
  const fmt = (n: number) => n.toLocaleString("it-IT", {maximumFractionDigits:3});
  return <div className="space-y-2">
    {righe.length > 8 && <input type="search" className="w-full rounded-md border bg-background p-2" placeholder={t("Cerca una lavorazione")} aria-label={t("Cerca una lavorazione")} value={cerca} onChange={e => { cercaVoce(e.target.value); mostra(8); }} />}
    {!visibili.length && <p>{t("Nessuna lavorazione disponibile.")}</p>}
    {visibili.slice(0,limite).map(l => {
      const id = chiaveLavorazione(l);
      const testo = scritte[id] ?? "";
      const n = Number(testo.replace(",","."));
      const q = l.modo === "quantita";
      const base = q ? l.quantita_contratto : 100;
      const prima = q ? l.quantita_fatta : l.percentuale;
      const valida = (testo === "" || /\d/.test(testo)) && /^\d*(?:[.,]\d{0,3})?$/.test(testo) && Number.isFinite(n) && n >= 0 && (q || n <= 100);
      const dopo = anteprimaAOggi(l, valida ? n : null);
      const resta = residuoAOggi(l, valida ? n : null);
      const oltre = q && base != null && n > Number((base - (prima ?? 0)).toFixed(3));
      return <section key={id} className="rounded-md border bg-background p-2">
        <p className="text-xs text-muted-foreground">{l.fase}</p>
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm">{l.lavorazione}</strong><span>{q ? l.unita : "%"}</span>
        </div>
        <div className="mt-2 grid grid-cols-4 items-end gap-1 text-center text-xs tabular-nums">
          <div>{t("Previsto")}<div className="py-2 font-semibold">{base == null ? "—" : fmt(base)}</div></div>
          <div>{t("Già fatto")}<div className="py-2 font-semibold">{fmt(prima ?? 0)}</div></div>
          <label className="text-primary">{q ? t("Oggi") : t("A oggi")}
            <input inputMode="decimal" aria-label={l.lavorazione + " · " + (q ? t("Oggi") : t("A oggi"))}
              className="mt-1 h-9 w-full rounded border border-primary bg-background text-center font-semibold"
              value={testo} aria-invalid={!valida || oltre} onChange={e => scrivi({...scritte, [id]:e.target.value})} />
          </label>
          <div>{t("Resta")}<div className="py-2 font-semibold">{!valida || oltre ? "—" : q ? resta == null ? "—" : fmt(resta) : fmt(100-dopo.percentuale)}</div></div>
        </div>
        {!valida || oltre ? <p role="alert" className="text-xs text-destructive">{oltre ? t("Oltre la quantità prevista. Verifica se è un extra.") : t("Controlla il valore inserito.")}</p> :
          <div className="flex items-center gap-2 text-xs"><progress max={100} value={dopo.percentuale} className="h-1.5 min-w-0 flex-1"/>{dopo.percentuale}%</div>}
      </section>;
    })}
    {visibili.length > limite && <button type="button" className="underline" onClick={() => mostra(limite+8)}>{t("Mostra altre lavorazioni")}</button>}
  </div>;
}

function Commessa({ companyId }: {companyId:string}) {
  const t = useT();
  const [id, scegli] = useState<string>();
  const righe = useQuery({
    queryKey: ["anteprima-computo", id, companyId],
    enabled: !!id,
    queryFn: () => leggiLavorazioniDelGiorno(id!, "rapportino", null),
    retry: 1,
  });
  return <>
    <OrderSelectCombobox companyId={companyId} soloOperative value={id} onChange={scegli} filtroIniziale="all" ariaLabel={t("Commessa di prova")} />
    {righe.isLoading && <p role="status">{t("Caricamento lavorazioni…")}</p>}
    {righe.isError ? <p role="alert">{t("Computo non disponibile.")} <button type="button" className="underline" onClick={() => void righe.refetch()}>{t("Riprova")}</button></p> :
      righe.data && <Misure key={id} righe={righe.data} />}
  </>;
}

export function ProvaComputo({ companyId, fasi }: {companyId?:string; fasi?: boolean}) {
  const t = useT();
  return <div className="space-y-2 text-sm">
    <p className="text-xs text-muted-foreground">{fasi ? t("Indica la percentuale complessiva raggiunta, non solo il lavoro di oggi.") : companyId ? t("Lavorazioni della commessa in sola lettura. Le prove non aggiornano il cantiere.") : t("Prova le quantità di oggi. Nessun aggiornamento alla commessa.")}</p>
    {companyId ? <Commessa key={companyId} companyId={companyId} /> : fasi ? <Misure righe={perFasi} /> : <Misure esempio righe={esempi} />}
  </div>;
}

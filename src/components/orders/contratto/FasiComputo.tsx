import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { contractSommaVoci, type ContractExtract } from "@/lib/orders/contractExtract";
import { aggiornaComputo } from "@/lib/orders/revisioneComputo";

type Props = { extract: ContractExtract; onModifica: (e: ContractExtract) => void };

export function FasiComputo({ extract, onModifica }: Props) {
  const t = useT();
  const [selezione, seleziona] = useState<number[]>([]);
  const [nome, setNome] = useState("");
  const [destinazione, setDestinazione] = useState("");
  const [rinomina, setRinomina] = useState<string | null>(null);
  const gruppi = new Map<string, number[]>();
  extract.voci.forEach((v, i) => {
    const fase = v.capitolo || "";
    if (!gruppi.has(fase)) gruppi.set(fase, []);
    gruppi.get(fase)!.push(i);
  });
  const fasi = [...gruppi.keys()].filter(Boolean);
  const pulito = nome.trim().replace(/\s+/g," ");
  const duplicato = fasi.some(f => f !== rinomina && f.toLowerCase() === pulito.toLowerCase());
  const reset = () => { seleziona([]); setRinomina(null); setDestinazione(""); setNome(""); };
  function sposta(fase: string) {
    const indici = new Set(rinomina != null ? gruppi.get(rinomina) : selezione);
    const aggiornato = aggiornaComputo(extract, extract.voci.map((v,i) => indici.has(i) ? { ...v, capitolo: fase } : v));
    if (rinomina != null) {
      const giorni = extract.fasi_lavoro?.find(f => f.nome === rinomina)?.giorni ?? null;
      aggiornato.fasi_lavoro = aggiornato.fasi_lavoro?.map(f => f.nome === fase ? { ...f, giorni } : f);
    }
    onModifica(aggiornato);
    reset();
  }
  return <section className="space-y-2 text-xs">
    <p>{t("Seleziona le voci da spostare oppure seleziona una fase intera per unirla a un’altra.")}</p>
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2">
      {rinomina != null ? <strong>{rinomina || t("Senza capitolo")}</strong> : <>
        <strong>{t("Selezionate")} · {selezione.length}</strong>
        <select className="h-8 max-w-48 rounded border bg-background" aria-label={t("Fase di destinazione")} value={destinazione} onChange={e => setDestinazione(e.target.value)}>
          <option value="">{t("Nuova fase")}</option>
          {fasi.map(f => <option key={f}>{f}</option>)}
        </select>
      </>}
      {!destinazione && <Input className="h-8 w-44 text-xs" maxLength={80} aria-label={t("Nome fase")} placeholder={t("Nome fase")} value={nome} onChange={e => setNome(e.target.value)} />}
      <Button type="button" size="sm" disabled={(rinomina == null && !selezione.length) || (!destinazione && (!pulito || duplicato))}
        onClick={() => sposta(destinazione || pulito)}>{rinomina != null ? t("Salva nome") : destinazione ? t("Sposta") : t("Crea e sposta")}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={reset}>{t("Annulla")}</Button>
      {!destinazione && duplicato && <span role="alert">{t("Esiste già una fase con questo nome.")}</span>}
    </div>
    <div className="max-h-[45vh] space-y-2 overflow-auto">
      {[...gruppi].map(([fase, ids]) => {
        const righe = ids.map(i => extract.voci[i]);
        const titolo = fase || t("Senza capitolo");
        const tutte = ids.every(i => selezione.includes(i));
        const dati = extract.fasi_lavoro?.find(f => f.nome === fase);
        return <details className="rounded-md border" key={fase}>
          <summary className="cursor-pointer bg-muted/40 p-3 font-medium"><span className="float-right tabular-nums">{formatCurrency(contractSommaVoci({...extract, voci: righe}))}</span>{titolo} · {ids.length} {ids.length === 1 ? t("voce") : t("voci")}</summary>
          <div className="flex flex-wrap items-center gap-2 p-2">
            <label><input type="checkbox" disabled={rinomina != null} checked={tutte} onChange={() => seleziona(tutte ? selezione.filter(i => !ids.includes(i)) : [...new Set([...selezione, ...ids])])} /> {t("Tutta la fase")}</label>
            <Button type="button" size="sm" variant="outline" aria-label={t("Rinomina") + " " + titolo} onClick={() => { reset(); setRinomina(fase); setNome(fase); }}>{t("Rinomina")}</Button>
            {dati && <label className="flex items-center gap-1">{t("Giorni")}<Input type="number" min={1} className="h-7 w-20" value={dati.giorni ?? ""} onChange={e => {
              const n = Math.round(Number(e.target.value));
              onModifica({...extract, fasi_lavoro: extract.fasi_lavoro?.map(f => f === dati ? {...f, giorni: n > 0 ? n : null} : f)});
            }}/></label>}
          </div>
          {ids.map(i => {
            const v = extract.voci[i];
            return <label key={i} className="flex cursor-pointer items-center gap-2 border-t p-2 hover:bg-muted/40">
              <input type="checkbox" aria-label={t("Seleziona voce") + " " + (i+1)} disabled={rinomina != null} checked={selezione.includes(i)} onChange={e => seleziona(e.target.checked ? [...selezione,i] : selezione.filter(j => j !== i))} />
              <span>#{i+1}</span><span className="min-w-0 flex-1 truncate" title={v.descrizione}>{v.codice} · {v.descrizione}</span>
              <span>{v.quantita_da_confermare ? "—" : v.quantita} {v.unita}</span>
              <strong>{!v.quantita ? t("Esclusa") : formatCurrency(v.importo_eur ?? v.quantita*v.prezzo_unitario_eur)}</strong>
            </label>;
          })}
        </details>;
      })}
    </div>
    <div className="flex justify-between font-semibold"><span>{extract.voci.length} {t("voci")}</span><span>{formatCurrency(contractSommaVoci(extract))}</span></div>
  </section>;
}

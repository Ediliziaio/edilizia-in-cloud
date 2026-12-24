import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { unisciDocumenti } from "@/lib/orders/pdfMultiplo";

import type { RendicontoGiornaliero } from "@/lib/rendiconti/rendicontiGiornalieri";
type Riga = { rendiconto?: RendicontoGiornaliero & {committente_id?:string|null}; id: string; label: string; pdf_url?: string | null };

export function PdfMultiplo({ tipo, righe, aperto, onAperto }: {
  tipo: "rapportini" | "rendiconti";
  righe: Riga[];
  /** Con `onAperto` il pulsante non c'è: la finestra si apre da fuori (menu «⋯» della testata). */
  aperto?: boolean;
  onAperto?: (v: boolean) => void;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [apertoQui, apriQui] = useState(false);
  const open = onAperto ? !!aperto : apertoQui;
  const apri = onAperto ?? apriQui;
  const [ids, scegli] = useState<string[]>([]);
  const [passo, avanzamento] = useState(0);
  const [errore, segnala] = useState("");
  const [formato, setFormato] = useState("commessa");
  const compatto = formato !== "singoli";
  const gruppo = (doc: NonNullable<Riga["rendiconto"]>) =>
    (formato === "cliente" && doc.committente_id ? "cliente:"+doc.committente_id : doc.order_id) + "/" + doc.data.slice(0,7);
  const [persona, filtra] = useState("");
  const azienda = effectiveCompany?.id;
  const persone = useQuery({
    queryKey: ["pdf-rendiconti-persone", azienda, righe.map(r => r.id)],
    enabled: open && tipo === "rendiconti" && !!azienda,
    queryFn: async ({ signal }) => {
      const perPersona = new Map<string, { nome: string; documenti: Set<string> }>();
      for (let i = 0; i < righe.length; i += 80) {
        const documenti = righe.slice(i, i + 80).map(r => r.id);
        for (let start = 0; ; start += 500) {
          const { data, error } = await supabase.from("appalto_rendiconto_righe")
            .select("rendiconto_giornaliero_id, employee_id, employees!appalto_rendiconto_righe_employee_id_fkey(first_name,last_name)")
            .eq("company_id", azienda!).in("rendiconto_giornaliero_id", documenti)
            .not("employee_id", "is", null).order("id").range(start, start + 499).abortSignal(signal);
          if (error) throw error;
          for (const r of data) {
            if (!r.employee_id || !r.employees || !r.rendiconto_giornaliero_id) continue;
            const nome = [r.employees.last_name, r.employees.first_name].filter(Boolean).join(" ");
            const item = perPersona.get(r.employee_id) ?? { nome, documenti: new Set<string>() };
            item.documenti.add(r.rendiconto_giornaliero_id);
            perPersona.set(r.employee_id, item);
          }
          if (data.length < 500) break;
        }
      }
      return perPersona;
    },
  });
  const attivo = useRef(true);
  useEffect(() => { attivo.current = true; return () => { attivo.current = false; }; }, []);
  if (!effectiveCompany || !righe.length) return null;
  const insieme = new Set(ids);
  const visibili = persona ? righe.filter(r => persone.data?.get(persona)?.documenti.has(r.id)) : righe;
  const scelte = visibili.filter(r => insieme.has(r.id));
  const totGruppi = tipo === "rendiconti" && compatto && scelte.every(r => r.rendiconto)
    ? new Set(scelte.map(r => gruppo(r.rendiconto!))).size : scelte.length;
  const tutti = visibili.length > 0 && scelte.length === visibili.length;
  const nome = tipo === "rapportini" ? t("Rapportini") : t("Rendiconti");
  const genera = async (stampa: boolean) => {
    if (passo || !scelte.length) return;
    const tab = stampa ? window.open("", "_blank") : null;
    if (stampa && !tab) return segnala(t("Operazione non riuscita. Riprova."));
    if (tab) { tab.opener = null; tab.document.title = nome; }
    segnala("");
    avanzamento(1);
    const mappa = new Map(scelte.map(r => [r.id, r]));
    let corrente = "";
    try {
      const gruppi = new Map<string, NonNullable<Riga["rendiconto"]>[]>();
      if (tipo === "rendiconti" && compatto && scelte.every(r => r.rendiconto)) {
        for (const { rendiconto: doc } of mappa.values()) {
          if (!doc) throw new Error();
          const key = gruppo(doc);
          const lista = gruppi.get(key) ?? [];
          lista.push(doc);
          gruppi.set(key, lista);
        }
      }
      const file = await unisciDocumenti(gruppi.size ? [...gruppi.keys()] : [...mappa.keys()], async id => {
        const lista = gruppi.get(id);
        if (lista) {
          if (!attivo.current) throw new Error();
          corrente = mappa.get(lista[0].id)!.label;
          const { preparaRendicontoPeriodo } = await import("@/lib/documentiOperativi/preparaRendicontoPeriodo");
          const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
          return generaPdfOperativo(await preparaRendicontoPeriodo(effectiveCompany.id, lista[0].order_id, lista, true, formato === "cliente" ? lista[0].committente_id ?? undefined : undefined), effectiveCompany);
        }
        if (!attivo.current) throw new Error();
        const r = mappa.get(id)!;
        corrente = r.label;
        if (tipo === "rendiconti") {
          const { preparaRendicontoGiornaliero } = await import("@/lib/documentiOperativi/preparaRendicontoGiornaliero");
          const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
          return generaPdfOperativo(await preparaRendicontoGiornaliero(effectiveCompany.id, id), effectiveCompany);
        }
        const { requestRapportinoPdf } = await import("@/lib/campo/rapportinoPdf");
        const { linkFileRiservato } = await import("@/lib/storage/fileRiservati");
        const res = r.pdf_url?.includes("/rapportino-v4-") ? { pdf_url: r.pdf_url, warnings: [] } : await requestRapportinoPdf(id);
        if (res.warnings.length) toast.warning(res.warnings.join(" "));
        const url = await linkFileRiservato(res.pdf_url);
        if (!url || !url.includes("/object/sign/campo-rapportini/")) throw new Error();
        const risposta = await fetch(url);
        if (!risposta.ok) throw new Error();
        return risposta.blob();
      }, avanzamento);
      if (!attivo.current || tab?.closed) throw new Error();
      const url = URL.createObjectURL(file);
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      if (tab) tab.location.replace(url);
      else {
        const a = document.createElement("a");
        a.href = url;
        a.download = tipo + ".pdf";
        a.click();
      }
    } catch (error) {
      tab?.close();
      if (error instanceof Error && error.message.startsWith("Regimi IVA diversi")) return segnala(error.message);
      segnala(corrente + " · " + t("PDF non disponibile, riprova."));
    } finally { avanzamento(0); }
  };
  return <Dialog open={open} onOpenChange={v => { if (!passo) apri(v); }}>
    {!onAperto && <Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => apri(true)}>{nome} · PDF ({righe.length})</Button>}
    <DialogContent className="max-w-xl">
      <DialogTitle>{nome} · PDF</DialogTitle>
      <DialogDescription>{scelte.length}/{visibili.length}</DialogDescription>
      {tipo === "rendiconti" && righe.every(r => r.rendiconto) && <label className="flex items-center gap-2 text-sm">
        Formato
        <select className="min-w-0 flex-1 rounded border p-2" disabled={!!passo} value={formato} onChange={e=>setFormato(e.target.value)}>
          <option value="commessa">Riepilogo mensile per commessa</option>
          <option value="cliente">Riepilogo mensile per committente</option>
          <option value="singoli">Rendiconti singoli</option>
        </select>
      </label>}
      {tipo === "rendiconti" && scelte.length > 0 && scelte.every(r => r.rendiconto) && (
        <p className="text-sm text-muted-foreground" role="status">
          {totGruppi} {totGruppi === 1 ? "sezione" : "sezioni"} · {scelte.filter(r => r.rendiconto?.stato === "bozza").length} bozze · {scelte.reduce((sum,r) => sum + r.rendiconto!.senza_prezzo,0)} voci senza prezzo
        </p>
      )}
      <fieldset disabled={!!passo}>
        {tipo === "rendiconti" && persone.isError && <p role="alert">{t("Persona")} · {t("non disponibile, riprova")}</p>}
        {tipo === "rendiconti" && !!persone.data?.size && <select aria-label={t("Persona")} className="mb-1 w-full rounded-md border p-2 text-sm"
          value={persona} onChange={e => { filtra(e.target.value); scegli([]); }}>
          <option value="">{t("Tutte le persone")}</option>
          {[...persone.data].sort((a,b) => a[1].nome.localeCompare(b[1].nome)).map(([id, p]) =>
            <option key={id} value={id}>{p.nome} ({p.documenti.size})</option>)}
        </select>}
        <label className="flex items-center gap-3 py-2 font-medium"><input type="checkbox" checked={tutti}
          onChange={() => scegli(tutti ? [] : visibili.map(r => r.id))}/>{t("Seleziona tutti")}</label>
        <div className="max-h-[45dvh] divide-y overflow-auto rounded-lg border">
          {visibili.map(r => <label key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
            <input type="checkbox" checked={insieme.has(r.id)} onChange={() => scegli(insieme.has(r.id) ? ids.filter(i => i !== r.id) : [...ids, r.id])}/>{r.label}
          </label>)}
        </div>
      </fieldset>
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {passo > 0 && <span role="status">{passo}/{totGruppi}</span>}
        <Button type="button" disabled={!!passo || !scelte.length} variant="outline" onClick={() => void genera(true)}>{t("Apri PDF per la stampa")}</Button>
        <Button type="button" disabled={!!passo || !scelte.length} onClick={() => void genera(false)}>{t("Scarica PDF")}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

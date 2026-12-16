import { UniformSelect } from "@/components/ui/uniform-select";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { unisciDocumenti } from "@/lib/orders/pdfMultiplo";

type Riga = { id: string; label: string; pdf_url?: string | null };

export function PdfMultiplo({ tipo, righe }: { tipo: "rapportini" | "rendiconti"; righe: Riga[] }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [open, apri] = useState(false);
  const [ids, scegli] = useState<string[]>([]);
  const [passo, avanzamento] = useState(0);
  const [errore, segnala] = useState("");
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
      const file = await unisciDocumenti([...mappa.keys()], async id => {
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
    } catch {
      tab?.close();
      segnala(corrente + " · " + t("PDF non disponibile, riprova."));
    } finally { avanzamento(0); }
  };
  return <Dialog open={open} onOpenChange={v => { if (!passo) apri(v); }}>
    <Button type="button" variant="outline" size="sm" onClick={() => apri(true)}>{nome} · PDF ({righe.length})</Button>
    <DialogContent className="max-w-xl">
      <DialogTitle>{nome} · PDF</DialogTitle>
      <DialogDescription>{scelte.length}/{visibili.length}</DialogDescription>
      <fieldset disabled={!!passo}>
        {tipo === "rendiconti" && persone.isError && <p role="alert">{t("Persona")} · {t("non disponibile, riprova")}</p>}
        {tipo === "rendiconti" && !!persone.data?.size && <UniformSelect aria-label={t("Persona")} className="mb-1 w-full rounded-md border p-2 text-sm"
          value={persona} onChange={e => { filtra(e.target.value); scegli([]); }}>
          <option value="">{t("Tutte le persone")}</option>
          {[...persone.data].sort((a,b) => a[1].nome.localeCompare(b[1].nome)).map(([id, p]) =>
            <option key={id} value={id}>{p.nome} ({p.documenti.size})</option>)}
        </UniformSelect>}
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
        {passo > 0 && <span role="status">{passo}/{scelte.length}</span>}
        <Button type="button" disabled={!!passo || !scelte.length} variant="outline" onClick={() => void genera(true)}>{t("Apri PDF per la stampa")}</Button>
        <Button type="button" disabled={!!passo || !scelte.length} onClick={() => void genera(false)}>{t("Scarica PDF")}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

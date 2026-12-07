/**
 * La proposta diventa un fatto (07/12/2026).
 *
 * `distinta_correggi` è del 01/12 e fino a oggi non lo chiamava nessuna pagina:
 * il classificatore diceva «questa rata il fornitore la incassa in tre» e non
 * c'era un bottone per dirlo al sistema. Qui c'è.
 *
 * Quello che la persona scrive vince: il modulo nasce con la proposta già
 * dentro, ma ogni numero si cambia. Le scadenze delle rate nate da una
 * spezzatura restano vuote di proposito — dedurle sarebbe inventare una data,
 * e su questo progetto le date inventate sono già costate 147.424,82 € di rate
 * senza scadenza.
 *
 * Si disfa: ogni correzione lascia una riga in `distinta_correzioni`, e il
 * registro ha il bottone «Disfa» accanto a ognuna.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeStrumento, type RigaConfronto } from "@/lib/finance/registroDistinte";

/** Quanti pezzi al massimo: oltre, `distinta_correggi` rifiuta. */
const MAX_PEZZI = 24;

const arrotonda = (n: number) => Math.round(n * 100) / 100;

function titolo(t: (s: string) => string, azione: string): string {
  switch (azione) {
    case "spezza_rata": return t("Spezza la rata");
    case "correggi_metodo": return t("Correggi il metodo di pagamento");
    case "sposta_scadenza": return t("Sposta la scadenza");
    case "scrivi_netto": return t("Scrivi l'importo della banca");
    case "riapri_insoluto": return t("Riapri l'insoluto");
    case "accetta_senza_modifica": return t("Accetta questa differenza");
    default: return t("Correggi");
  }
}

export function DistintaCorreggiDialog({
  movimentoId, riga, strumento, dataDistinta, onFatto, onChiudi,
}: {
  movimentoId: string;
  riga: RigaConfronto;
  strumento: string;
  dataDistinta: string;
  onFatto: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const azione = riga.azione ?? "accetta_senza_modifica";
  const metodo = strumento?.toLowerCase() === "rid" ? "rid" : "riba";
  const importoRata = Number(riga.nostro?.importo ?? 0);

  // La proposta, già dentro il modulo. `pezzi` e `importo_pezzo` vengono dal
  // classificatore; se non ci sono, due pezzi uguali e la persona corregge.
  const pezziProposti = Math.min(MAX_PEZZI, Math.max(2, Number(riga.proposta?.pezzi ?? 2)));
  const pezzoProposto = Number(riga.proposta?.importo_pezzo ?? arrotonda(importoRata / pezziProposti));
  const [importi, setImporti] = useState<string[]>(() =>
    Array.from({ length: pezziProposti }, (_, i) =>
      // L'ultimo pezzo prende il resto, così la somma torna al centesimo senza
      // che la persona debba rifare l'arrotondamento a mano.
      String(i === pezziProposti - 1
        ? arrotonda(importoRata - pezzoProposto * (pezziProposti - 1))
        : arrotonda(pezzoProposto)).replace(".", ",")));
  const [scadenze, setScadenze] = useState<string[]>(() =>
    Array.from({ length: pezziProposti }, (_, i) => (i === 0 ? (riga.nostro?.scadenza ?? "") : "")));
  const [ancheMetodo, setAncheMetodo] = useState(false);
  const [scadenza, setScadenza] = useState(dataDistinta ?? "");
  const [importo, setImporto] = useState(() =>
    String(arrotonda(Number(riga.loro?.importo ?? importoRata))).replace(".", ","));
  const [nota, setNota] = useState("");

  const numero = (s: string) => Number(String(s).replace(/\./g, "").replace(",", "."));
  const somma = arrotonda(importi.reduce((s, x) => s + (numero(x) || 0), 0));
  const restaDaCoprire = arrotonda(importoRata - somma);

  const cambiaPezzi = (n: number) => {
    const quanti = Math.min(MAX_PEZZI, Math.max(2, n));
    const pezzo = arrotonda(importoRata / quanti);
    setImporti(Array.from({ length: quanti }, (_, i) =>
      String(i === quanti - 1 ? arrotonda(importoRata - pezzo * (quanti - 1)) : pezzo).replace(".", ",")));
    setScadenze(Array.from({ length: quanti }, (_, i) =>
      (i === 0 ? (riga.nostro?.scadenza ?? "") : "")));
  };

  // Il motivo per cui il bottone è spento, scritto. Un bottone spento e muto
  // fa riaprire la stessa finestra tre volte.
  const manca = (() => {
    if (azione === "spezza_rata") {
      if (importi.some((x) => !(numero(x) > 0))) return t("Ogni pezzo deve avere un importo.");
      if (Math.abs(restaDaCoprire) >= 0.005) {
        return restaDaCoprire > 0
          ? t("Mancano {importo}: spezzando la rata il totale non può cambiare.", { importo: formatCurrency(restaDaCoprire) })
          : t("Ci sono {importo} di troppo: spezzando la rata il totale non può cambiare.", { importo: formatCurrency(-restaDaCoprire) });
      }
      if (scadenze.some((s) => !s)) return t("Ogni pezzo ha bisogno della sua scadenza.");
      return null;
    }
    if (azione === "sposta_scadenza" && !scadenza) return t("Serve la nuova scadenza.");
    if (azione === "scrivi_netto" && !(numero(importo) > 0)) return t("Serve l'importo che la banca ha addebitato.");
    if (azione === "accetta_senza_modifica" && !nota.trim()) {
      return t("Una differenza si accetta solo con il perché scritto.");
    }
    return null;
  })();

  const correggi = useMutation({
    mutationFn: async () => {
      const dati: Record<string, unknown> = {};
      if (riga.nostro?.rata_id) dati.rata_id = riga.nostro.rata_id;
      if (riga.loro?.effetto_id) dati.effetti = [{ id: riga.loro.effetto_id }];
      if (nota.trim()) dati.nota = nota.trim();
      if (azione === "spezza_rata") {
        dati.importi = importi.map((x) => arrotonda(numero(x)));
        dati.scadenze = scadenze;
        if (ancheMetodo) dati.metodo = metodo;
      }
      if (azione === "correggi_metodo") dati.metodo = metodo;
      if (azione === "sposta_scadenza") dati.scadenza = scadenza;
      if (azione === "scrivi_netto") dati.importo = arrotonda(numero(importo));
      // `distinta_correggi` è del 01/12/2026 e nei tipi generati non c'è.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("distinta_correggi", {
        p_movimento: movimentoId,
        p_famiglia: riga.famiglia ?? "fattura_mancante",
        p_azione: azione,
        p_dati: dati,
      });
      if (error) throw new Error(error.message);
      return data as { accordo?: { fornitore?: string; rate?: number; da_scrivere?: boolean } | null };
    },
    onSuccess: (r) => {
      toast.success(t("Fatto. Si disfa dal registro, sotto «Correzioni fatte»."));
      // L'accordo col fornitore non si scrive da qui: lo conferma una persona
      // dalla scheda del fornitore. Qui si dice solo che è venuto fuori.
      if (r?.accordo?.da_scrivere && r.accordo.fornitore && r.accordo.rate) {
        toast.info(t("{fornitore} sembra incassare in {n} rate: puoi scriverlo nel suo accordo.",
          { fornitore: r.accordo.fornitore, n: r.accordo.rate }));
      }
      onFatto();
      onChiudi();
    },
    onError: (e: Error) => toast.error(e.message || t("Correzione non riuscita")),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && !correggi.isPending && onChiudi()}>
      <DialogContent className="max-h-[92dvh] w-[96vw] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{titolo(t, azione)}</DialogTitle>
          <DialogDescription className="text-xs">
            {riga.nostro?.fornitore ?? riga.loro?.fornitore ?? t("senza fornitore")}
            {riga.nostro?.numero_fattura ? ` · ${t("fattura {n}", { n: riga.nostro.numero_fattura })}` : ""}
            {riga.nostro?.importo != null ? ` · ${formatCurrency(riga.nostro.importo)}` : ""}
          </DialogDescription>
        </DialogHeader>

        {riga.prova && (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{riga.prova}</p>
        )}

        <div className="space-y-3 text-sm">
          {azione === "spezza_rata" && (
            <>
              <div className="flex items-center gap-2">
                <Label htmlFor="pezzi" className="text-xs">{t("In quanti pezzi")}</Label>
                <Input
                  id="pezzi" type="number" min={2} max={MAX_PEZZI} value={importi.length}
                  onChange={(e) => cambiaPezzi(Number(e.target.value))}
                  className="h-8 w-20 text-xs"
                />
                <span className="text-xs text-muted-foreground">
                  {t("di {importo} in tutto", { importo: formatCurrency(importoRata) })}
                </span>
              </div>
              <div className="space-y-1.5">
                {importi.map((x, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-[11px] text-muted-foreground">
                      {t("pezzo {n}", { n: i + 1 })}
                    </span>
                    <Input
                      value={x} inputMode="decimal" aria-label={t("Importo del pezzo {n}", { n: i + 1 })}
                      onChange={(e) => setImporti((v) => v.map((y, k) => (k === i ? e.target.value : y)))}
                      className="h-8 text-right text-xs tabular-nums"
                    />
                    <Input
                      type="date" value={scadenze[i] ?? ""} aria-label={t("Scadenza del pezzo {n}", { n: i + 1 })}
                      onChange={(e) => setScadenze((v) => v.map((y, k) => (k === i ? e.target.value : y)))}
                      className="h-8 w-[9.5rem] text-xs"
                    />
                  </div>
                ))}
              </div>
              <p className={cn("text-xs", Math.abs(restaDaCoprire) >= 0.005 ? "text-destructive" : "text-muted-foreground")}>
                {t("Somma dei pezzi: {somma} di {totale}", { somma: formatCurrency(somma), totale: formatCurrency(importoRata) })}
              </p>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox checked={ancheMetodo} onCheckedChange={(v) => setAncheMetodo(v === true)} />
                {t("Segna le rate come {strumento}: la banca le ha ritirate così.", { strumento: nomeStrumento(strumento) })}
              </label>
            </>
          )}

          {azione === "correggi_metodo" && (
            <p className="text-xs text-muted-foreground">
              {t("La rata passerà a {strumento}: la banca l'ha ritirata, e il metodo scritto sulla rata è un altro.",
                 { strumento: nomeStrumento(strumento) })}
            </p>
          )}

          {azione === "sposta_scadenza" && (
            <div className="space-y-1">
              <Label htmlFor="scadenza" className="text-xs">{t("Nuova scadenza")}</Label>
              <Input id="scadenza" type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)}
                     className="h-8 w-[11rem] text-xs" />
              <p className="text-[11px] text-muted-foreground">
                {t("Il giorno in cui la banca ha presentato l'effetto: {data}.", { data: formatDateIt(dataDistinta) })}
              </p>
            </div>
          )}

          {azione === "scrivi_netto" && (
            <div className="space-y-1">
              <Label htmlFor="netto" className="text-xs">{t("Importo addebitato dalla banca")}</Label>
              <Input id="netto" value={importo} inputMode="decimal" onChange={(e) => setImporto(e.target.value)}
                     className="h-8 w-[11rem] text-right text-xs tabular-nums" />
              <p className="text-[11px] text-muted-foreground">
                {t("La rata era {prima}: resta scritto sulla rata da quanto a quanto è cambiata.",
                   { prima: formatCurrency(importoRata) })}
              </p>
            </div>
          )}

          {azione === "riapri_insoluto" && (
            <p className="text-xs text-muted-foreground">
              {t("La rata torna insoluta, e il debito verso il fornitore con lei.")}
            </p>
          )}

          <div className="space-y-1">
            <Label htmlFor="nota" className="text-xs">
              {azione === "accetta_senza_modifica" ? t("Perché va bene così") : t("Nota (facoltativa)")}
            </Label>
            <Textarea id="nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2}
                      className="text-xs"
                      placeholder={azione === "accetta_senza_modifica"
                        ? t("Resta scritto chi l'ha deciso e quando.") : ""} />
          </div>

          {manca && (
            <p className="flex items-start gap-1.5 text-xs text-destructive">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {manca}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onChiudi} disabled={correggi.isPending}>
            {t("Annulla")}
          </Button>
          <Button size="sm" disabled={!!manca || correggi.isPending} onClick={() => correggi.mutate()}>
            {correggi.isPending && <Loader2 aria-hidden="true" className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {t("Applica")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

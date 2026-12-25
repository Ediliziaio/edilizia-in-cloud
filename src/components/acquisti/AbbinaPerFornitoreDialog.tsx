/**
 * «Abbina per fornitore»: le fatture senza partita IVA né codice fiscale, una riga per nome.
 * Si sceglie il fornitore una volta e vale per tutte le fatture di quel nome. Dove in rubrica c'è un
 * solo fornitore con lo stesso nome è già proposto, ma niente è selezionato da solo: decide la persona.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FornitoreCombobox } from "@/components/orders/FornitoreCombobox";
import { useAssegnaFornitore, useFattureSenzaFornitore } from "@/hooks/useFattureSenzaFornitore";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AbbinaPerFornitoreDialog({ companyId, trigger, onAperto }: { companyId: string; trigger: ReactNode; onAperto?: (aperto: boolean) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [scelti, setScelti] = useState<Record<string, string>>({});
  const [cambia, setCambia] = useState<Set<string>>(new Set());
  const [selezione, setSelezione] = useState<Set<string>>(new Set());
  const { data, isLoading, isError, refetch } = useFattureSenzaFornitore(companyId, aperto);
  const assegna = useAssegnaFornitore(companyId);

  const gruppi = data?.gruppi ?? [];
  const nomi = new Map((data?.fornitori ?? []).map((f) => [f.id, f.name]));
  const fornitoreDi = (g: { chiave: string; proposto: string | null }) => scelti[g.chiave] ?? g.proposto;
  const conProposta = gruppi.filter((g) => g.proposto);
  const daFare = gruppi.filter((g) => selezione.has(g.chiave) && fornitoreDi(g));
  const quante = daFare.reduce((n, g) => n + g.ids.length, 0);
  const tutteScelte = conProposta.length > 0 && conProposta.every((g) => selezione.has(g.chiave));
  const segna = (chiave: string, v: boolean) =>
    setSelezione((s) => { const n = new Set(s); if (v) n.add(chiave); else n.delete(chiave); return n; });
  const azzera = () => { setSelezione(new Set()); setScelti({}); setCambia(new Set()); };

  return (
    <Dialog open={aperto} onOpenChange={(v) => { if (assegna.isPending) return; setAperto(v); onAperto?.(v); if (!v) azzera(); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Abbina le fatture per fornitore")}</DialogTitle>
          <DialogDescription>
            {t("Scegli il fornitore una volta: vale per tutte le fatture con quel nome. Prendono anche il suo conto di costo, se ne ha uno.")}
          </DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-sm text-muted-foreground">{t("Carico…")}</p>}
        {isError && (
          <p role="alert" className="text-sm text-destructive">
            {t("Non riesco a leggere le fatture.")}{" "}
            <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
          </p>
        )}
        {data && !gruppi.length && !data.senzaNome && <p className="text-sm text-muted-foreground">{t("Nessuna fattura da abbinare per nome.")}</p>}
        {!!data?.senzaNome && (
          <p className="text-sm text-muted-foreground">
            {t("Fatture anche senza nome: {n}. Si guardano una per una.", { n: data.senzaNome })}{" "}
            <Link to="/azienda/documenti/fatture-ricevute" className="text-primary hover:underline">{t("Fatture ricevute")}</Link>
          </p>
        )}
        {gruppi.length > 0 && (
          <>
            {conProposta.length > 0 && (
              <label className="flex items-center gap-3 px-3 text-sm">
                <Checkbox
                  checked={tutteScelte}
                  disabled={assegna.isPending}
                  onCheckedChange={(v) => setSelezione((s) => {
                    const n = new Set(s);
                    for (const g of conProposta) if (v === true) n.add(g.chiave); else n.delete(g.chiave);
                    return n;
                  })}
                />
                {t("Seleziona quelli con lo stesso nome in rubrica ({n})", { n: conProposta.length })}
              </label>
            )}
            <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border">
              {gruppi.map((g) => {
                const scelto = fornitoreDi(g);
                const cerca = !scelto || cambia.has(g.chiave);
                return (
                  <li key={g.chiave} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3 py-2 text-sm sm:grid-cols-[1.25rem_minmax(0,1fr)_16rem] sm:items-center">
                    <Checkbox
                      checked={selezione.has(g.chiave) && !!scelto}
                      disabled={!scelto || assegna.isPending}
                      onCheckedChange={(v) => segna(g.chiave, v === true)}
                      aria-label={t("Seleziona {nome}", { nome: g.nome })}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium" title={g.nome}>{g.nome}</p>
                      <p className="text-xs text-muted-foreground">
                        {g.ids.length === 1 ? t("1 fattura") : t("{n} fatture", { n: g.ids.length })} · {formatCurrency(g.totale)}
                        {g.ultima && ` · ${g.prima && g.prima !== g.ultima ? `${formatDateShort(g.prima)} – ` : ""}${formatDateShort(g.ultima)}`}
                      </p>
                      {g.omonimi && !scelto && <p className="text-xs text-orange-800 dark:text-orange-300">{t("Più fornitori con questo nome: scegli tu quale.")}</p>}
                    </div>
                    <div className="col-start-2 min-w-0 sm:col-start-auto">
                      {cerca ? (
                        <FornitoreCombobox
                          etichetta={`${t("Fornitore per {nome}", { nome: g.nome })}${scelto ? `: ${nomi.get(scelto)}` : ""}`}
                          fornitori={data!.fornitori}
                          value={scelto ?? ""}
                          onChange={(id) => {
                            setScelti((s) => ({ ...s, [g.chiave]: id }));
                            setCambia((s) => { const n = new Set(s); n.delete(g.chiave); return n; });
                            segna(g.chiave, true);
                          }}
                        />
                      ) : (
                        <p className="flex items-center justify-between gap-2">
                          <span className="truncate" title={nomi.get(scelto)}>→ {nomi.get(scelto)}</span>
                          <button
                            type="button"
                            className="shrink-0 text-xs text-primary hover:underline"
                            disabled={assegna.isPending}
                            aria-label={t("Cambia il fornitore di {nome}", { nome: g.nome })}
                            onClick={() => setCambia((s) => new Set(s).add(g.chiave))}
                          >
                            {t("Cambia")}
                          </button>
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t("Il fornitore non c'è?")}{" "}
                <Link to="/azienda/documenti/tipi-fornitori" className="text-primary hover:underline">{t("Aggiungilo da Tipi dei fornitori")}</Link>
              </p>
              <Button
                size="sm"
                disabled={!quante || assegna.isPending}
                onClick={() => assegna.mutate(daFare.map((g) => ({ ids: g.ids, fornitoreId: fornitoreDi(g)! })), { onSuccess: azzera })}
              >
                {assegna.isPending ? t("Assegno…") : quante ? t("Assegna {n} fatture", { n: quante }) : t("Assegna")}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

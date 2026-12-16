import { UniformSelect } from "@/components/ui/uniform-select";
import { usePuoVedereImpresa } from "@/components/preventivatore/usePuoVedereImpresa";
import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { specializzazione } from "@/lib/moduli-vendita/settori";
import {
  calcMargineRiga,
  calcRigaImporto,
} from "@/lib/preventivi/calcoliComputo";
import type { RstComputoVoce, RstUnitaMisura } from "@/types/ristrutturazione";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const euro = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
const positivo = (s: string) =>
  /^\d+(?:[.,]\d+)?$/.test(s.trim()) ? Number(s.replace(",", ".")) : NaN;
const soldi = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function ConfiguraServizio({
  id,
  azienda,
  progetto,
  righe,
  aggiungi,
}: {
  id: string;
  azienda: string;
  progetto: string;
  righe: RstComputoVoce[];
  aggiungi: (v: RstComputoVoce[]) => void;
}) {
  const t = useT();
  const costi = usePuoVedereImpresa();
  const servizio = specializzazione(id);
  const [dati, setDati] = useState<Record<string, string>>({});
  const [unita, setUnita] = useState<RstUnitaMisura>(servizio?.unit ?? "cad");
  if (!servizio || !azienda) return null;
  const viaggio = servizio.area.id === "trasporti" && unita === "cad";
  const fiori =
    [
      "florovivaismo-aiuole-ornamentali",
      "florovivaismo-fornitura-e-posa-di-fiori",
    ].includes(id) && unita === "cad";

  const campo = (key: string, label: string, testo = false) => (
    <label className="grid gap-1 text-xs font-medium">
      {label}
      <Input
        inputMode={testo ? "text" : "decimal"}
        value={dati[key] ?? ""}
        onChange={(e) => setDati({ ...dati, [key]: e.target.value })}
      />
    </label>
  );
  const numero = (key: string) => positivo(dati[key] ?? "");
  const fattore = viaggio || fiori ? numero("fattore") : 1;
  const quantita = fiori ? Math.ceil(numero("q") * fattore) : numero("q");
  const extra = viaggio ? positivo(dati.extra || "0") : 0;
  const spese =
    viaggio && costi
      ? ["carburante", "pedaggio", "mezzo", "assicurazione"].reduce(
          (tot, k) => tot + positivo(dati[k] || "0"),
          0,
        )
      : 0;
  const riga = {
    quantita,
    prezzo_unitario: soldi(numero("p") * (viaggio ? fattore : 1) + extra),
    costo_materiali: costi ? soldi(numero("m") + spese) : 0,
    costo_manodopera: costi ? numero("l") : 0,
    sconto_pct: positivo(dati.s || "0"),
  };
  const valida =
    Object.values(riga).every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e9,
    ) &&
    fattore > 0 &&
    riga.sconto_pct <= 100 &&
    quantita > 0 &&
    (unita !== "cad" || Number.isInteger(quantita)) &&
    riga.prezzo_unitario > 0;
  const importo = valida ? calcRigaImporto(riga) : null;
  const margine = valida && costi ? calcMargineRiga(riga) : null;
  const dettaglio = viaggio
    ? fattore +
      " km × " +
      numero("p") +
      " €/km" +
      (extra ? " + " + euro.format(extra) : "")
    : fiori
      ? numero("q") + " m² × " + fattore + " cad/m²"
      : "";
  const descrizione = [servizio.title, dati.note?.trim(), dettaglio]
    .filter(Boolean)
    .join(" · ");
  const duplicata = righe.some(
    (v) =>
      v.capitolo_nome === servizio.area.title && v.descrizione === descrizione,
  );
  return (
    <details className="rounded-xl border bg-background p-4">
      <summary className="cursor-pointer font-semibold">
        {t("Configura")} · {servizio.title}
      </summary>
      <p className="my-3 text-sm text-muted-foreground">{servizio.focus}</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {campo("note", t("Descrizione"), true)}
        <label className="grid gap-1 text-xs font-medium">
          {t("Unità di misura")}
          <UniformSelect
            className="h-10 rounded-md border bg-background px-2"
            value={unita}
            onChange={(e) => {
              setUnita(e.target.value as RstUnitaMisura);
              setDati({ note: dati.note ?? "" });
            }}
          >
            {["cad", "mq", "ml", "mc", "h", "kg", "corpo"].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </UniformSelect>
        </label>
        {campo(
          "q",
          viaggio
            ? t("Viaggi")
            : fiori
              ? t("Superficie") + " (m²)"
              : t("Quantità"),
        )}
        {viaggio && campo("fattore", t("Distanza") + " (km A/R)")}
        {fiori && campo("fattore", "cad/m²")}
        {campo(
          "p",
          t("Prezzo di vendita") + (viaggio ? " (€/km)" : " (€/" + unita + ")"),
        )}
        {viaggio && campo("extra", t("Importo fisso") + " (€/cad)")}
        {costi && (
          <>
            {campo(
              "m",
              (viaggio ? t("Altri costi") : t("Costo materiali")) +
                " (€/" +
                unita +
                ")",
            )}
            {campo("l", t("Costo manodopera") + " (€/" + unita + ")")}
            {viaggio && (
              <>
                {campo("carburante", t("Carburante") + " (€/cad)")}
                {campo("pedaggio", t("Pedaggio") + " (€/cad)")}
                {campo("mezzo", t("Attrezzature") + " (€/cad)")}
                {campo("assicurazione", t("Assicurazione") + " (€/cad)")}
              </>
            )}
          </>
        )}
        {campo("s", t("Sconto %"))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <output>
          {t("Totale")} {importo == null ? "—" : euro.format(importo)}
          {costi && (
            <>
              {" "}
              · {t("Margine")}{" "}
              {margine?.margineEur == null
                ? "—"
                : euro.format(margine.margineEur)}
              {margine?.marginePct != null &&
                " (" +
                  margine.marginePct.toLocaleString("it-IT", {
                    maximumFractionDigits: 2,
                  }) +
                  "%)"}
            </>
          )}
        </output>
        <Button
          type="button"
          disabled={!valida || duplicata}
          onClick={() => {
            if (!valida || duplicata) return;
            aggiungi([
              ...righe,
              {
                ...riga,
                importo,
                id: crypto.randomUUID(),
                company_id: azienda,
                progetto_id: progetto,
                capitolo_nome: servizio.area.title,
                descrizione,
                unita_misura: unita,
                listino_voce_id: null,
                ordine: righe.length,
                margine_eur: margine?.margineEur ?? null,
                margine_pct: margine?.marginePct ?? null,
              },
            ]);
            setDati({});
          }}
        >
          {duplicata ? t("Già presente") : t("Aggiungi al computo")}
        </Button>
      </div>
    </details>
  );
}

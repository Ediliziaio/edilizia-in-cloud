/**
 * BillingDetailsCard — il modulo dei dati di fatturazione, dentro la finestra aperta da Pagamenti (che ha già
 * titolo e descrizione: qui non si ripetono).
 *
 * Form per inserire/modificare i dati di fatturazione del cliente,
 * che possono differire dall'anagrafica company (es. holding paga per
 * sussidiaria, P.IVA diversa, indirizzo legale diverso).
 *
 * Persistenza: company_billing_details (1:1 con companies).
 */
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Building2, Save, Loader2 } from "lucide-react";
import { useBillingDetails, useSaveBillingDetails, type BillingDetailsInput } from "@/hooks/useBillingDetails";
import { useAuth } from "@/contexts/AuthContext";
import { conDatiAzienda, erroriDatiFatturazione, italiana } from "@/lib/impostazioni/datiFatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const EMPTY: BillingDetailsInput = {
  legal_name: "",
  vat_number: "",
  tax_code: "",
  address_line1: "",
  address_line2: "",
  postal_code: "",
  city: "",
  province: "",
  country: "IT",
  pec: "",
  sdi_code: "",
  invoice_email: "",
  payment_method: "card",
};

/** Un campo con la sua etichetta e, sotto, il motivo se non va bene (o l'aiuto). */
function Campo({ id, etichetta, errore, aiuto, largo, children }: { id: string; etichetta: string; errore?: string; aiuto?: string; largo?: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <div className={`space-y-1.5${largo ? " sm:col-span-2" : ""}`}>
      <Label htmlFor={id}>{etichetta}</Label>
      {children}
      {errore ? <p id={`${id}-errore`} role="alert" className="text-xs text-destructive">{t(errore)}</p>
        : aiuto ? <p className="text-xs text-muted-foreground">{aiuto}</p> : null}
    </div>
  );
}

export function BillingDetailsCard({ onSalvato, onModificato }: { onSalvato?: () => void; onModificato?: (modificato: boolean) => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { data, isLoading, isError, refetch } = useBillingDetails();
  const save = useSaveBillingDetails();
  const [controllato, setControllato] = useState(false);
  const [form, setForm] = useState<BillingDetailsInput>(EMPTY);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (data) {
      setForm({
        legal_name: data.legal_name ?? "",
        vat_number: data.vat_number ?? "",
        tax_code: data.tax_code ?? "",
        address_line1: data.address_line1 ?? "",
        address_line2: data.address_line2 ?? "",
        postal_code: data.postal_code ?? "",
        city: data.city ?? "",
        province: data.province ?? "",
        country: data.country ?? "IT",
        pec: data.pec ?? "",
        sdi_code: data.sdi_code ?? "",
        invoice_email: data.invoice_email ?? "",
        payment_method: data.payment_method ?? "card",
      });
      setDirty(false);
    }
  }, [data]);

  const update = (k: keyof BillingDetailsInput, v: string | null) => {
    setForm((p) => ({ ...p, [k]: v }));
    setDirty(true);
  };

  useEffect(() => { onModificato?.(dirty); }, [dirty, onModificato]);

  const errori = controllato ? erroriDatiFatturazione(form) : {};
  const inItalia = italiana(form);
  const campo = (k: keyof BillingDetailsInput, id: string) => ({
    id,
    value: form[k] ?? "",
    "aria-invalid": errori[k] ? true : undefined,
    "aria-describedby": errori[k] ? `${id}-errore` : undefined,
  });

  const handleSave = () => {
    setControllato(true);
    if (Object.keys(erroriDatiFatturazione(form)).length > 0) return;
    save.mutate(form, { onSuccess: () => { setDirty(false); onSalvato?.(); } });
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-2/3" />
      </div>
    );
  }
  // Un modulo vuoto dopo una lettura fallita farebbe riscrivere, da capo, dati che ci sono già.
  if (isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-4">
        <p className="text-sm">{t("Non riusciamo a leggere i dati di fatturazione.")}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
          <p className="text-sm text-muted-foreground">{t("Se sono gli stessi della tua azienda, li riportiamo noi.")}</p>
          <Button
            type="button" size="sm" variant="outline" className="gap-1.5"
            onClick={() => { setForm((f) => conDatiAzienda(f, (effectiveCompany ?? {}) as Parameters<typeof conDatiAzienda>[1])); setDirty(true); }}
          >
            <Building2 className="h-3.5 w-3.5" /> {t("Usa i dati dell'azienda")}
          </Button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="bd-legal-name" etichetta={t("Ragione sociale / Nome*")} errore={errori.legal_name} largo>
          <Input {...campo("legal_name", "bd-legal-name")} onChange={(e) => update("legal_name", e.target.value)} placeholder={t("es. Rossi Costruzioni S.r.l.")} maxLength={200} />
        </Campo>
        <Campo id="bd-vat" etichetta={t("Partita IVA")} errore={errori.vat_number} aiuto={t("Senza partita IVA basta il codice fiscale.")}>
          <Input {...campo("vat_number", "bd-vat")} onChange={(e) => update("vat_number", e.target.value)} placeholder="12345678901" maxLength={20} />
        </Campo>
        <Campo id="bd-cf" etichetta={t("Codice Fiscale")} errore={errori.tax_code}>
          <Input {...campo("tax_code", "bd-cf")} onChange={(e) => update("tax_code", e.target.value.toUpperCase())} placeholder="RSSMRA80A01H501Z" maxLength={16} />
        </Campo>
        <Campo id="bd-addr1" etichetta={t("Indirizzo*")} errore={errori.address_line1} largo>
          <CampoIndirizzo
            id="bd-addr1"
            value={form.address_line1 ?? ""}
            onChange={(v) => update("address_line1", v)}
            onScegli={(a) => riempiCampi(a, (campo, valore) =>
              update(({ via: "address_line1", citta: "city", cap: "postal_code", provincia: "province" } as const)[campo], valore))}
            placeholder="Via Roma 12"
          />
        </Campo>
        <Campo id="bd-addr2" etichetta={t("Indirizzo (riga 2)")} largo>
          <Input {...campo("address_line2", "bd-addr2")} onChange={(e) => update("address_line2", e.target.value)} placeholder={t("Scala B, Interno 5 (opzionale)")} />
        </Campo>
        <Campo id="bd-cap" etichetta={t("CAP*")} errore={errori.postal_code}>
          <Input {...campo("postal_code", "bd-cap")} onChange={(e) => update("postal_code", e.target.value)} placeholder="20100" maxLength={10} />
        </Campo>
        <Campo id="bd-city" etichetta={t("Città*")} errore={errori.city}>
          <Input {...campo("city", "bd-city")} onChange={(e) => update("city", e.target.value)} placeholder="Milano" />
        </Campo>
        <Campo id="bd-prov" etichetta={inItalia ? t("Provincia (sigla)*") : t("Provincia")} errore={errori.province}>
          <Input {...campo("province", "bd-prov")} onChange={(e) => update("province", e.target.value.toUpperCase().slice(0, 2))} placeholder="MI" maxLength={2} />
        </Campo>
        <Campo id="bd-country" etichetta={t("Paese")}>
          <Select value={form.country ?? "IT"} onValueChange={(v) => update("country", v)}>
            <SelectTrigger id="bd-country"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="IT">{t("Italia")}</SelectItem>
              <SelectItem value="SM">{t("San Marino")}</SelectItem>
              <SelectItem value="CH">{t("Svizzera")}</SelectItem>
              <SelectItem value="FR">{t("Francia")}</SelectItem>
              <SelectItem value="DE">{t("Germania")}</SelectItem>
              <SelectItem value="ES">{t("Spagna")}</SelectItem>
            </SelectContent>
          </Select>
        </Campo>
      </div>

      <div className="space-y-3 border-t pt-3">
        <h4 className="text-sm font-semibold">{t("Dove ricevi la fattura")}</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="bd-pec" etichetta="PEC" errore={errori.pec}>
            <Input {...campo("pec", "bd-pec")} type="email" onChange={(e) => update("pec", e.target.value)} placeholder="azienda@pec.it" />
          </Campo>
          <Campo id="bd-sdi" etichetta={t("Codice destinatario SDI")} errore={errori.sdi_code} aiuto={t("Lascia \"0000000\" se ricevi via PEC")}>
            <Input {...campo("sdi_code", "bd-sdi")} onChange={(e) => update("sdi_code", e.target.value.toUpperCase())} placeholder={t("0000000 oppure 7 caratteri")} maxLength={7} />
          </Campo>
          <Campo id="bd-inv-email" etichetta={t("Email per copia PDF fattura (opzionale)")} errore={errori.invoice_email} largo>
            <Input {...campo("invoice_email", "bd-inv-email")} type="email" onChange={(e) => update("invoice_email", e.target.value)} placeholder="amministrazione@tuaazienda.it" />
          </Campo>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        {Object.keys(errori).length > 0
          ? <span className="mr-auto text-xs text-destructive">{t("Correggi i campi segnati in rosso.")}</span>
          : dirty && <span className="mr-auto text-xs text-amber-700 dark:text-amber-400">{t("• Modifiche non salvate")}</span>}
        <Button onClick={handleSave} disabled={!dirty || save.isPending}>
          {save.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
          {t("Salva dati fatturazione")}
        </Button>
      </div>
    </div>
  );
}

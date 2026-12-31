import { z } from "zod";
import type { Fascicolo } from "./mese";

// Raccordo locale usa e getta. Non serializzare nel fascicolo né inviare a Silvio.
const cf = z.string().regex(/^[A-Z0-9]{16}$/);
const mappa = z.strictObject({
  azienda: z.uuid(),
  periodo: z.string(),
  cfAzienda: z.string().regex(/^[A-Z0-9]{11}([A-Z0-9]{5})?$/),
  persone: z.array(z.strictObject({ persona: z.uuid(), cf })).min(1).max(5000),
});
export function confrontaDenuncia(xml: string, raccordo: unknown, f: Fascicolo) {
  const m = mappa.parse(raccordo);
  const check = (ok: boolean) => {
    if (!ok) throw Error("Denuncia non confrontabile");
  };
  check(
    m.azienda === f.azienda && m.periodo === f.periodo && xml.length <= 3000000 &&
      !/<!DOCTYPE|<!ENTITY/i.test(xml),
  );
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  const tutti = (e: Element, n: string) => Array.from(e.getElementsByTagNameNS("*", n));
  const campo = (e: Element, n: string) => {
    const a = tutti(e, n);
    check(a.length === 1 && !a[0].childElementCount);
    const v = a[0].textContent?.trim() ?? "";
    check(v.length > 0);
    return v;
  };
  check(!tutti(root, "parsererror").length);
  const persone = new Map(m.persone.map((p) => [p.cf, p.persona]));
  const attese = new Set(f.paghe.filter((p) => p.tipo === "ordinaria").map((p) => p.persona));
  check(
    persone.size === m.persone.length && new Set(persone.values()).size === persone.size &&
      persone.size === attese.size && [...persone.values()].every((p) => attese.has(p)),
  );
  const viste = new Set<string>();
  const persona = (k: string) => {
    const p = persone.get(k);
    if (!p || viste.has(p)) throw Error("Identificativo assente o ambiguo");
    viste.add(p);
    return p;
  };
  if (root.localName === "DenunceMensili") {
    const aziende = tutti(root, "Azienda");
    check(
      aziende.length === 1 && campo(aziende[0], "CFAzienda") === m.cfAzienda &&
        campo(aziende[0], "AnnoMeseDenuncia") === m.periodo,
    );
    const posizioni = tutti(root, "PosContributiva");
    check(posizioni.length === 1 && aziende[0].contains(posizioni[0]));
    const righe = tutti(posizioni[0], "DenunciaIndividuale");
    check(righe.length === tutti(root, "DenunciaIndividuale").length);
    for (const r of righe) persona(campo(r, "CFLavoratore"));
    check(viste.size === attese.size);
    return "UniEmens · periodo e azienda riscontrati. Persone verificate " + viste.size;
  }
  const nodi = (e: Element, nome: string) => [...tutti(e, nome), ...tutti(e, "CNCE_" + nome)];
  let denuncia: Element = root;
  if (["FlussoInput", "CNCE_FlussoInput"].includes(root.localName)) {
    const denunce = nodi(root, "Denuncia");
    check(denunce.length === 1);
    denuncia = denunce[0];
    // Nessun dato del confronto può provenire da una sezione sorella.
    for (const nome of ["AnnoDenuncia", "MeseDenuncia", "SequenzaDenuncia", "CassaEdileDest", "CodiceImpresa"]) {
      check(tutti(root, nome).length === 1);
    }
    for (const nome of ["Lavoratore", "LavoroCantiere"]) {
      check(nodi(root, nome).every((e) => denuncia.contains(e)));
    }
  } else check(["Denuncia", "CNCE_Denuncia"].includes(root.localName) && !nodi(root, "Denuncia").length);
  check(
    campo(denuncia, "AnnoDenuncia") + "-" + campo(denuncia, "MeseDenuncia").padStart(2, "0") === f.periodo &&
      /^0{1,2}$/.test(campo(denuncia, "SequenzaDenuncia")),
  );
  const cassa = campo(denuncia, "CassaEdileDest"), impresa = campo(denuncia, "CodiceImpresa");
  const ore = new Map(f.ore.map((o) => [o.persona + o.ordine, o.dichiarate]));
  check(ore.size === f.ore.length && ore.size > 0);
  let count = 0;
  for (const r of nodi(denuncia, "Lavoratore")) {
    const p = persona(campo(r, "LV_CodiceFiscale"));
    const lavori = nodi(r, "LavoroCantiere");
    check(lavori.length > 0);
    for (const l of lavori) {
      const n = campo(l, "LC_NumCantiere");
      const c = f.cantieri.filter((x) => x.mut === n && x.cassa === cassa && x.impresa === impresa);
      const valore = campo(l, "LC_OREOrdinarie");
      check(c.length === 1 && /^\d{1,3}([.,]\d)?$/.test(valore));
      const k = p + c[0].ordine;
      check(ore.get(k) === Math.round(Number(valore.replace(",", ".")) * 100));
      ore.delete(k);
      count++;
    }
  }
  check(!ore.size && viste.size === attese.size && count === nodi(denuncia, "LavoroCantiere").length);
  return "MUT · " + count + " righe di ore ordinarie riscontrate";
}

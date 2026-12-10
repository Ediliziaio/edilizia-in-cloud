import { expect, it } from "vitest";
import { aggiungiElemento, modificaElemento } from "@/components/planimetrie/editor/comandi";
import { aPlanimetria, daPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { ARREDI_PRODUTTORI } from "../../../shared/planimetrie/arrediProduttori";
import { misureCambioModello } from "../../../shared/planimetrie/modelliArredo";
import { anteprimaModificheCasa3D } from "@/lib/planimetrie/modificheCasa3D";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";

it.each(ARREDI_PRODUTTORI)("il cambio $id applica le misure native e conserva posa e provenienza stimata", scheda => {
  const base = aggiungiElemento(piantaVuota(), { tipo: scheda.tipo, larghezza: 50, profondita: 54, altezza: 205 }, { x: 150, y: 210 }, { rotazione: 35 });
  const cambiata = modificaElemento(base.pianta, base.id, { modello: scheda.id });
  expect(cambiata.elementi![0]).toMatchObject({ ...scheda.misure, centro: { x: 150, y: 210 }, rotazione: 35,
    fonteIngombro: "catalogo", origineMisure: { larghezza: "stimata", profondita: "stimata", altezza: "stimata" } });
  const riaperta = daPlanimetria(aPlanimetria(cambiata));
  expect(riaperta.elementi![0]).toMatchObject({ ...scheda.misure, modello: scheda.id });
});

it("le misure esplicite precedono quelle di catalogo e lo stesso modello non resetta il personalizzato", () => {
  const base = aggiungiElemento(piantaVuota(), { tipo: "doccia", larghezza: 110, profondita: 80, altezza: 205 }, { x: 150, y: 210 });
  const cambiata = modificaElemento(base.pianta, base.id, { modello: "bette-air", larghezza: 110, altezza: 8 });
  expect(cambiata.elementi![0]).toMatchObject({ larghezza: 110, profondita: 90, altezza: 8,
    origineMisure: { larghezza: "rilevata", profondita: "stimata", altezza: "rilevata" } });
  const stessa = modificaElemento(cambiata, base.id, { modello: "bette-air" });
  expect(stessa.elementi![0]).toEqual(cambiata.elementi![0]);
  expect(modificaElemento(stessa, base.id, { rotazione: 90 }).elementi![0]).toMatchObject({ larghezza: 110, profondita: 90, altezza: 8 });
  expect(misureCambioModello(cambiata.elementi![0], "bette-air")).toBeUndefined();
});

it("la modifica dalla vista casa3D applica le dimensioni del nuovo piatto senza cambiare le altre misure manuali", () => {
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const stato = documento.livelli[0].fatto, locale = stato.locali[0];
  stato.elementi = [{ ...stato.elementi[0], id: "doccia", tipo: "doccia", modello: "walk_in", larghezza: 110, profondita: 80, altezza: 205, localeId: locale.id }];
  const anteprima = anteprimaModificheCasa3D(documento, "fatto", { tipo: "arredo", arredo: "doccia", modello: "bette-air" });
  expect(anteprima.errore).toBeUndefined();
  const cambiata = anteprima.documento.livelli[0].fatto.elementi.find(e => e.id === "doccia")!;
  expect(cambiata).toMatchObject({ modello: "bette-air", larghezza: 90, profondita: 90, altezza: 6.24,
    origineMisure: { larghezza: "stimata", profondita: "stimata", altezza: "stimata" } });
  const personalizzato = structuredClone(anteprima.documento);
  personalizzato.livelli[0].fatto.elementi[0].larghezza = 105;
  const soloColore = anteprimaModificheCasa3D(personalizzato, "fatto", { tipo: "arredo", arredo: "doccia", modello: "bette-air", colore: "#eeeeee" });
  expect(soloColore.documento.livelli[0].fatto.elementi[0].larghezza).toBe(105);
});

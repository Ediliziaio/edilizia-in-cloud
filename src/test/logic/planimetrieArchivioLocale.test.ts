import { lavoriDaPianta } from "@/lib/planimetrie/primaEDopo";
import { isDeepStrictEqual } from "node:util";
import { it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  validaPlanimetria,
  eAmbienteInterno,
  type Planimetria,
} from "../../../shared/planimetrie/modello";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import {
  aPlanimetria,
  daPlanimetria,
  datiVista,
} from "@/components/planimetrie/editor/adattatore";
import { rinominaStanza } from "@/components/planimetrie/editor/comandi";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { configuraPavimento } from "@/lib/planimetrie/fornituraPavimento";
import { preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";
import {
  scenaEdificio,
  pianiDaPlanimetria,
} from "@/lib/planimetrie/tred/edificio";
import {
  esportaDxf,
  esportaSvg,
  vistaDaPlanimetria,
} from "@/lib/planimetrie/esporta";
// Banco locale facoltativo. Solo documenti tecnici numerati, senza originali né credenziali.
// La cartella è esterna al repository e viene aperta in sola lettura.
const dir = process.env.EIC_CAMPIONI;
it.skipIf(!dir)(
  "simula le copie locali",
  () => {
    const risultati = [];
    const numeri = readdirSync(dir!)
      .filter((f) => /^\d+\.json$/.test(f))
      .map((f) => Number(f.split(".")[0]));
    expect(numeri.length).toBeGreaterThan(0);
    for (const n of numeri) {
      const d = JSON.parse(
        readFileSync(dir + "/" + n + ".json", "utf8"),
      ) as Planimetria;
      const esito = validaPlanimetria(d);
      const errori: string[] = [];
      const stats = {
        n,
        piani: d.livelli.length,
        locali: 0,
        muri: 0,
        aperture: 0,
        varianti: 0,
        viste: 0,
        mesh: 0,
        mq: 0,
        prove: 0,
        gruppi: 0,
        quotati: 0,
        errori,
      };
      risultati.push(stats);
      if (!esito.ok) {
        errori.push("schema");
        continue;
      }
      try {
        const scena = scenaEdificio(pianiDaPlanimetria(d), {
          vista: "fatto",
          impianti: true,
        });
        stats.mesh = scena.mesh.length;
        if (
          !stats.mesh ||
          !scena.mesh.every((m) => m.posizioni.every(Number.isFinite))
        )
          errori.push("3D");
        for (const l of d.livelli) {
          stats.locali += l.fatto.locali.length;
          stats.muri += l.fatto.muri.length;
          stats.aperture += l.fatto.aperture.length;
          stats.varianti += l.proposte.length;
          stats.mq += l.fatto.locali.reduce(
            (s, r) => s + areaPoligono(r.contorno) / 10000,
            0,
          );
          for (const variante of [undefined, ...l.proposte]) {
            const vista = vistaDaPlanimetria(d, {
              livelloId: l.id,
              modo: variante ? "progetto" : "fatto",
              propostaId: variante?.id,
            });
            const svg = esportaSvg(vista).svg;
            if (/NaN|Infinity/.test(svg) || esportaDxf(vista).dati.length < 200)
              errori.push("2D");
            stats.viste++;
          }
          for (const id of l.proposte.length
            ? l.proposte.map((p) => p.id)
            : ["A"]) {
            const pi = daPlanimetria(d, l.id, id);
            const locali = datiVista(pi, d, "progetto", l.id, id).locali;
            const interni = locali.filter(eAmbienteInterno);
            if (interni.length > 1) {
              stats.gruppi++;
              const insieme = interni.reduce(
                (p, loc) =>
                  rinominaStanza(
                    p,
                    loc.id,
                    loc,
                    {
                      finiture: {
                        ...loc.finiture,
                        pavimento: "Gres prova gruppo",
                        pavimentoSpecifico: true,
                      },
                    },
                    "progetto",
                  ),
                pi,
              );
              let modificata = aPlanimetria(insieme, d, l.id, id, pi);
              const pose = studioVariante(modificata, id).righe.filter(
                (r) => r.livelloId === l.id && r.pavimento?.tipo === "posa",
              );
              if (pose.length !== interni.length) errori.push("gruppo pose");
              for (const r of pose)
                modificata = configuraPavimento(modificata, id, r, {
                  sfrido: 10,
                  materiale: 35,
                  posa: 15,
                });
              const lavori = lavoriDaPianta(modificata, l.id, id);
              const stanze = lavori.stanze.filter((s) =>
                s.lavori.some((r) => r.genere === "fornitura"),
              );
              if (stanze.length !== interni.length)
                errori.push(
                  "preventivo raggruppato " +
                    stanze.length +
                    "/" +
                    interni.length,
                );
              const scenaProgetto = scenaEdificio(
                pianiDaPlanimetria(modificata, id),
                { vista: "progetto", impianti: true },
              );
              if (
                !scenaProgetto.mesh.length ||
                !scenaProgetto.mesh.every((m) =>
                  m.posizioni.every(Number.isFinite),
                )
              )
                errori.push("3D progetto");
            }
            for (const loc of interni) {
              const scelta =
                loc.finiture?.pavimento === "Parquet rovere"
                  ? "Gres grigio"
                  : "Parquet rovere";
              const nuova = rinominaStanza(
                pi,
                loc.id,
                loc,
                {
                  finiture: {
                    ...loc.finiture,
                    pavimento: scelta,
                    pavimentoSpecifico: true,
                  },
                },
                "progetto",
              );
              const copia = aPlanimetria(nuova, d, l.id, id, pi);
              stats.prove++;
              if (!validaPlanimetria(copia).ok) errori.push("schema dopo");
              const dopo = copia.livelli.find((p) => p.id === l.id)!;
              for (const k of [
                "muri",
                "aperture",
                "locali",
                "elementi",
              ] as const)
                if (!isDeepStrictEqual(l.fatto[k], dopo.fatto[k]))
                  errori.push("fatto " + k);
              const proposta = dopo.proposte.find((p) => p.id === id)!;
              if (proposta.locali.length !== locali.length)
                errori.push("numero locali");
              const risultato = proposta.locali.find((r) => r.id === loc.id);
              if (risultato?.finiture?.pavimento !== scelta)
                errori.push("scelta");
              if (
                risultato &&
                Math.abs(loc.mq - areaPoligono(risultato.contorno) / 10000) >
                  0.015
              )
                errori.push("mq");
              const righe = studioVariante(copia, id).righe.filter(
                (r) =>
                  r.livelloId === l.id &&
                  r.riferimento?.id === loc.id &&
                  r.pavimento?.tipo === "posa",
              );
              if (righe.length !== 1) {
                errori.push("pose " + righe.length);
                continue;
              }
              if (righe[0].quantita === null) {
                errori.push("sospesa");
                continue;
              }
              const edit = configuraPavimento(copia, id, righe[0], {
                sfrido: 10,
                materiale: 35,
                posa: 15,
              });
              const doc = JSON.parse(JSON.stringify(edit));
              if (!validaPlanimetria(doc).ok) errori.push("schema prezzi");
              const c = preparaComputoPlanimetria(doc, {
                varianteId: id,
                versione: 1,
                includiPrezzi: true,
              });
              const rr = c.capitoli
                .flatMap((g) => g.righe)
                .filter(
                  (r) =>
                    r.livelloId === l.id &&
                    r.riferimento?.id === loc.id &&
                    r.pavimento,
                );
              if (
                rr.length !== 2 ||
                !rr.some(
                  (r) =>
                    r.prezzo?.importo === 35 &&
                    Math.abs(r.quantita! - 1.1 * loc.mq) < 0.02,
                ) ||
                !rr.some(
                  (r) =>
                    r.prezzo?.importo === 15 &&
                    Math.abs(r.quantita! - loc.mq) < 0.02,
                )
              )
                errori.push("costo");
              else stats.quotati++;
            }
          }
        }
      } catch (e) {
        errori.push(e instanceof Error ? e.name : "errore");
      }
    }
    console.info("Collaudo locale delle planimetrie", risultati.map(({errori, ...r}) => ({...r, anomalie:errori.length})));
    expect(risultati.flatMap((r) => r.errori.map((e) => [r.n, e]))).toEqual([]);
    expect(risultati.every((r) => r.quotati === r.prove)).toBe(true);
  },
  120000,
);

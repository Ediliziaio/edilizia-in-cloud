/**
 * Fotogramma per il render AI: l'immagine di una vista del 3D più i metadati
 * (misure della stanza, aperture inquadrate). La fase 5b lo usa come immagine di
 * partenza quando non c'è una foto.
 *
 * Disegna in un canvas a parte, della misura chiesta, così il risultato non dipende
 * dalla finestra del browser. Importa three.js: caricarlo con `caricaFotogramma()`.
 */
import { movimentoInterni } from "./movimentoInterni";
import * as THREE from "three";
import { costruisciScena, scenaEdificio, metadatiFotogramma, type PianoPer3D, type MetadatiFotogramma, type PiantaPer3D, type Scena3D, type Telecamera3D, type Vista3D } from "@/lib/planimetrie/tred";
import { applicaTelecamera, adattaAmbiente, attendiTexture, cameraPerFotogramma, creaGruppo, liberaGruppo, preparaAmbiente } from "./scenaThree";
import { caricaPrato } from "./paesaggio";
import { creaAspetto, finestraPerLuce } from "./aspetto";
import { ammetteAlberiDiContesto, type OpzioniAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { posizioniArrediInquadrati } from "@/lib/planimetrie/tred/inquadraturaArredi";

export interface RichiestaFotogramma {
  pianta: PiantaPer3D;
  localeId: string;
  telecamera: Telecamera3D;
  /** Pixel; predefinito 1024 × 768. */
  larghezza?: number;
  altezza?: number;
  vista?: Vista3D;
  /** Arredi e sanitari nell'immagine. Predefinito: sì. */
  elementi?: boolean;
  /** Viste aperte del piano per il fascicolo; gli interni render mantengono il soffitto. */
  soffitto?: boolean;
  /** Prato intorno, in metri (viste da fuori). */
  terreno?: number;
  /** Viste da fuori di un edificio a più piani: tutti, uno sopra l'altro. */
  piani?: PianoPer3D[];
  /** Aspetto realistico (facciata, infissi, ora, alberi…) come nel 3D: per i render degli esterni. Senza, la vista è quella semplice di sempre. */
  aspetto?: OpzioniAspetto & { sfondoNeutro?: boolean };
  /** Geometria già costruita, da usare anche nel confronto con un altro motore. */
  scena?: Scena3D;
  quotaPiano?: number;
  animaInterni?: boolean;
  cinema?: boolean;
  urbano?: boolean;
  portaLibera?: string;
  decora?: boolean;
}

export interface Fotogramma {
  png: Blob;
  metadati: MetadatiFotogramma;
}

export function descriviFotogramma(r: RichiestaFotogramma): MetadatiFotogramma {
  const larghezza = r.larghezza ?? 1024;
  const altezza = r.altezza ?? 768;
  const vista = r.vista ?? "progetto";
  const metadati = metadatiFotogramma(r.pianta, r.localeId, r.telecamera, { larghezza, altezza }, vista);
  if (!metadati) throw new Error("Locale non trovato nella pianta.");
  metadati.arredi_inclusi = r.elementi !== false;
  const posizioni = metadati.arredi_inclusi ? posizioniArrediInquadrati(r.pianta, r.localeId, r.telecamera, larghezza / altezza) : [];
  metadati.posizioni_arredi = posizioni;
  metadati.arredi_inquadrati = posizioni.map(e => e.id);
  return metadati;
}

export async function catturaFotogramma(r: RichiestaFotogramma): Promise<Fotogramma> {
  const metadati = descriviFotogramma(r);
  const png = await disegnaFotogramma(r);
  return { png, metadati };
}

export type RichiestaVistaProgetto = Omit<RichiestaFotogramma, "localeId">;

/** Inquadratura di edificio o di un esterno, anche quando la pianta contiene soltanto muri, aree o campi. */
export function catturaVistaProgetto(r: RichiestaVistaProgetto & { localeId?: string }): Promise<Blob> {
  return disegnaFotogramma(r);
}

type Ripresa = (canvas: HTMLCanvasElement, disegna: (vista: Telecamera3D, tempo?: number) => void) => Promise<void>;
export async function riprendiStanza(r: RichiestaFotogramma, ripresa: Ripresa) {
  await disegnaFotogramma(r, ripresa);
}

async function disegnaFotogramma(r: RichiestaVistaProgetto & { localeId?: string }, ripresa?: Ripresa) {
  const larghezza = r.larghezza ?? 1024;
  const altezza = r.altezza ?? 768;
  const vista = r.vista ?? "progetto";
  const opzioni = { vista, soffitto: r.soffitto ?? true, elementi: r.elementi ?? true, terreno: r.terreno };
  const base = r.scena ?? (r.piani && r.piani.length > 1 ? scenaEdificio(r.piani, opzioni) : costruisciScena(r.pianta, opzioni));
  const scena = base.mesh.some(m => m.auto || m.arredoCatalogo)
    ? await (await import("@/lib/planimetrie/tred/modelliDettagliati")).scenaConModelliDettagliati(base)
    : base;
  const canvas = document.createElement("canvas");
  canvas.width = larghezza;
  canvas.height = altezza;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(larghezza, altezza, false);
  const scene = new THREE.Scene();
  const ambiente = preparaAmbiente(renderer, scene);
  adattaAmbiente(ambiente, scena);
  const gruppo = creaGruppo(scena);
  if (r.portaLibera) {
    for (const o of gruppo.children) {
      if (o.userData.id === "ante-porta:"+r.portaLibera || o.userData.id === "ferramenta-porta:"+r.portaLibera) o.visible = false;
    }
  }
  scene.add(gruppo);
  const camera = cameraPerFotogramma(r.telecamera, larghezza / altezza);
  // con l'aspetto scelto (facciata, infissi, cielo, ora, alberi) la vista è quella del 3D realistico
  const aspetto = r.aspetto?.realistico ? creaAspetto({ renderer, scene, camera }) : null;
  let erba: { aggiorna: (t:number)=>void; libera:()=>void } | undefined;
  let liberaSet: (() => void) | undefined;
  try {
    const [foto] = await Promise.all([aspetto && r.aspetto?.alberi ? caricaPrato(r.urbano ? "piazza" : "prato") : undefined, attendiTexture(gruppo)]);
    if (aspetto && r.aspetto) {
      aspetto.dimensiona(larghezza, altezza);
      aspetto.applica(gruppo, scena, r.aspetto, ambiente, r.aspetto.dentro && r.localeId ? finestraPerLuce(r.pianta, r.localeId, vista, r.quotaPiano) : undefined,
        { foto, urbano:r.urbano, pianta: opzioni.elementi ? r.pianta : undefined, quota: r.quotaPiano });
      if (r.cinema && r.localeId && r.aspetto.dentro) {
        const { preparaSet } = await import("./setCinema");
        liberaSet = preparaSet(scene, gruppo, r.pianta, r.localeId, ambiente.sole,
          finestraPerLuce(r.pianta, r.localeId, vista, r.quotaPiano), !!r.decora);
        ambiente.sole.shadow.needsUpdate = renderer.shadowMap.needsUpdate = true;
      }
      if (r.cinema && !r.aspetto.dentro && !r.urbano && r.aspetto.alberi && ambiente.terreno.visible && ammetteAlberiDiContesto(scena)) {
        const { erbaAlVento } = await import("./setCinema");
        erba = erbaAlVento(scene, scena.limiti);
      }
      aspetto.disegna();
    } else {
      renderer.render(scene, camera);
    }
    const anima = ripresa && r.animaInterni && r.localeId ? movimentoInterni(gruppo, r.pianta, r.localeId, vista) : undefined;
    const lampade = r.cinema && r.aspetto?.luce === "sera"
      ? scene.children.filter((o): o is THREE.PointLight => o instanceof THREE.PointLight)
        .map(luce => ({ luce, intensita: luce.intensity })) : [];
    if (ripresa) await ripresa(canvas, (vista, tempo = 0) => {
      if (renderer.getContext().isContextLost()) throw Error("Memoria grafica insufficiente. Prova con meno scene.");
      erba?.aggiorna(tempo);
      if (anima) {
        anima(tempo);
        renderer.shadowMap.needsUpdate = ambiente.sole.shadow.needsUpdate = true;
      }
      for (const { luce, intensita } of lampade)
        luce.intensity = intensita * (.32 + .68 * THREE.MathUtils.smoothstep(tempo, .03, .31));
      applicaTelecamera(camera, vista);
      if (aspetto) aspetto.disegna(); else renderer.render(scene, camera);
    });
    // La callback ha già consumato i fotogrammi. Evita la copia PNG finale, anche in 4K.
    if (ripresa) return new Blob();
    return await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("Immagine non creata."))), "image/png"));
  } finally {
    erba?.libera();
    liberaSet?.();
    aspetto?.libera();
    liberaGruppo(gruppo);
    ambiente.libera();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

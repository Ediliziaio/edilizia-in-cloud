import { pianteDaPlanimetria } from "../tred/adattatore";
import type { Planimetria } from "../../../../shared/planimetrie/modello";

export function cacheSerie(documento: Planimetria, materialiAmbito: string) {
  const piani = new Map<string, ReturnType<typeof pianteDaPlanimetria>>();
  return (livelloId: string, propostaId?: string) => {
    const key = JSON.stringify([livelloId, propostaId]);
    const presente = piani.get(key);
    if (presente) return presente;
    const piante = pianteDaPlanimetria(documento, { livelloId, propostaId, materialiAmbito });
    piani.set(key, piante);
    return piante;
  };
}

// I due operatori possono chiedere contemporaneamente la stessa inquadratura.
export function riusaVista<T>(limite = 8) {
  const viste = new Map<string, Promise<T>>();
  return (key: string, crea: () => Promise<T>) => {
    const presente = viste.get(key);
    if (presente) return presente;
    const nuova = crea().catch(error => {
      if (viste.get(key) === nuova) viste.delete(key);
      throw error;
    });
    if (viste.size >= limite) viste.delete(viste.keys().next().value!);
    viste.set(key, nuova);
    return nuova;
  };
}

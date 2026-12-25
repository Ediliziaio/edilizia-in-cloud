import { puntoIscrizione } from "@/lib/formazione/corsi";
import type { PortalLearningEnrollment } from "@/lib/portalLearningApi";

export interface StatisticheIscrizioniCorso {
  assegnati: number;
  finiti: number;
  inRitardo: number;
}

/** Quante persone per corso, dalle iscrizioni vere: i contatori scritti nel corso (38 iscritti, 76%) erano dimostrativi. */
export function statisticheIscrizioni(
  courseIds: readonly string[],
  enrollments: readonly Pick<PortalLearningEnrollment, "courseId" | "status" | "progressPercent" | "dueAt">[],
  oggi: string,
): Map<string, StatisticheIscrizioniCorso> {
  const righe = new Map(courseIds.map((id) => [id, { assegnati: 0, finiti: 0, inRitardo: 0 }]));
  for (const enrollment of enrollments) {
    const riga = righe.get(enrollment.courseId);
    if (!riga) continue;
    const punto = puntoIscrizione(enrollment, oggi);
    riga.assegnati++;
    if (punto === "finito") riga.finiti++;
    if (punto === "in_ritardo") riga.inRitardo++;
  }
  return righe;
}

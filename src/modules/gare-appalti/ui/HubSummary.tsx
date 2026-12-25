import type { ReactNode } from 'react';
import { FasciaNumeri } from '@/components/shared/FasciaNumeri';

/** La fascia dei numeri comune, con il titolo e l'azione del blocco. */
export function HubSummary({ title, description, children, action }: { title: string; description?: string; children: ReactNode; action?: ReactNode; eyebrow?: string }) {
 return <section aria-label={title} className="mb-3 space-y-2">
  {(description || action) && <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{description}</p>{action}</div>}
  <FasciaNumeri label={title}>{children}</FasciaNumeri>
 </section>;
}

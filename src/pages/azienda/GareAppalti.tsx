import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { GareWorkspace, LegacyGareSection } from '@/modules/gare-appalti/GareWorkspace';
import { GareHub, GareEntry } from '@/modules/gare-appalti/pages/GareHub';
import { WorkspaceProvider } from '@/modules/gare-appalti/WorkspaceContext';
import { gareRoot, gareSections, isGarePage } from '@/modules/gare-appalti/navigation';
import { gareClient, gareLocalOnly, useGarePilot } from '@/modules/gare-appalti/useGarePilot';
import { GareJobSession } from '@/modules/gare-appalti/ai/GareJobSession';
import type { Company } from '@/modules/gare-appalti/types';
import '@/modules/gare-appalti/ui/gare-design.css';
import '@/modules/gare-appalti/ui/gare-polish.css';
import '@/modules/gare-appalti/ui/gare-portfolio.css';
import '@/modules/gare-appalti/ui/gare-refinement.css';

const GuidedJourney = lazy(() => import('@/modules/gare-appalti/journey/GuidedJourneyPage').then(m => ({ default: m.GuidedJourneyPage })));
const TenderForm = lazy(() => import('@/modules/gare-appalti/pages/TenderForm').then(m => ({ default: m.TenderFormPage })));
const TenderDetail = lazy(() => import('@/modules/gare-appalti/pages/TenderDetail').then(m => ({ default: m.TenderDetailPage })));
const DraftEditor = lazy(() => import('@/modules/gare-appalti/ai/AiDraftEditor').then(m => ({ default: m.AiDraftEditorPage })));

export default function GareAppalti() {
  const pilot = useGarePilot();
  const location = useLocation();
  const enabled = !!pilot.role && !!pilot.company && !!pilot.userId;
  const company = useQuery({
    queryKey: ['gare', pilot.company?.id, 'company', pilot.userId],
    enabled,
    queryFn: async () => {
      const { data, error } = await gareClient.from('gare_companies')
        .select('id,name,profile,updated_at').eq('id', pilot.company?.id).single();
      if (error) throw error;
      return data as Company;
    },
  });

  if (pilot.loading || (enabled && company.isPending)) {
    return <p role="status" className="p-6 text-sm text-muted-foreground">Apertura Gare e appalti…</p>;
  }
  if (pilot.accessError || (enabled && company.isError)) {
    return <div role="alert" className="p-6 text-sm">
      <p>Impossibile verificare l’accesso alle gare. Controlla la connessione e riprova.</p>
      <button className="mt-3 underline" onClick={() => pilot.accessError ? pilot.retryAccess() : company.refetch()}>Riprova</button>
    </div>;
  }
  if (!pilot.role || !pilot.userId || !company.data || company.isError) return <Navigate to="/azienda" replace />;

  const member = { user_id: pilot.userId, company_id: company.data.id, company: company.data, role: pilot.role };
  return (
    <div className="gare-app ga-pages-root min-w-0 rounded-xl p-3 sm:p-4">
      {gareLocalOnly&&<p className="ga-local-trial-banner" role="status"><strong>Prova locale isolata</strong> · Dati e bozze di Gare salvati su questo Mac. Atti reali, impresa dimostrativa.</p>}
      <WorkspaceProvider summary={isGarePage(location.pathname)} key={`${member.company_id}:${member.user_id}`} member={member} client={gareClient}>
        <GareJobSession />
        <GareWorkspace>
          <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">Apertura scheda…</p>}>
            <Routes>
              <Route index element={<GareEntry />} />
              {gareSections.filter(section=>section.path).map(({ id,path }) => <Route key={id} path={path} element={<GareHub />} />)}
              <Route path="opportunita" element={<LegacyGareSection section="opportunita" />} />
              <Route path="disponibili" element={<LegacyGareSection section="disponibili" />} />
              <Route path="fonti" element={<LegacyGareSection section="fonti" />} />
              <Route path="lavorazione" element={<LegacyGareSection section="partecipazioni" />} />
              <Route path="partecipazioni" element={<LegacyGareSection section="partecipazioni" />} />
              <Route path="nuova" element={<TenderForm />} />
              <Route path="procedure/:tenderId" element={<TenderDetail />} />
              <Route path="procedure/:tenderId/modifica" element={<TenderForm />} />
              <Route path="partecipazioni/:participationId" element={<TenderDetail />} />
              <Route path="partecipazioni/:participationId/prepara" element={<GuidedJourney />} />
              <Route path="partecipazioni/:participationId/documenti/:draftId" element={<DraftEditor />} />
              <Route path="*" element={<Navigate to={gareRoot} replace />} />
            </Routes>
          </Suspense>
        </GareWorkspace>
      </WorkspaceProvider>
    </div>
  );
}

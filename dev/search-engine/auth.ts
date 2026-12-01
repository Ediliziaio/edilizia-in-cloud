export const DEMO_COMPANY = 'd2000000-0000-4000-a000-000000000002';
export const useAuth = () => ({
  user: { id: '00000000-0000-4000-a000-000000000001' },
  role: 'company_admin', userRoles: ['company_admin'], viewAsRole: null, viewAsUserId: null,
  effectiveCompany: { id: DEMO_COMPANY, name: 'Demo Azienda 2 S.r.l.' },
});
export const useEffectiveCompanyId = () => DEMO_COMPANY;

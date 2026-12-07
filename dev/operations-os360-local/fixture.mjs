// Synthetic identities only. No hosted account, token or customer record is used.
export const COMPANY='d2000000-0000-4000-a000-000000000002';
export const ACTOR='d2000000-0000-4000-a000-000000000010';
export const company={id:COMPANY,name:'Demo Azienda 2',status:'active',is_demo:true,onboarding_completed:true,onboarding_vertical_completed:true,subscription_status:'active',created_at:'2026-01-01T00:00:00Z'};
export const user={id:ACTOR,aud:'authenticated',role:'authenticated',email:'collaudo@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
export const profile={id:ACTOR,company_id:COMPANY,first_name:'Collaudo',last_name:'Locale',email:user.email,is_active:true,onboarding_completed:true,company};
export const uuid=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`;

/** A team pool follows its booked member; a personal calendar stays the external destination. */
export async function bookingCalendarDestination(db:any,appointment:any,companyId:string){
 if(!appointment.id||!appointment.calendar_id)return appointment;
 const {data:stored,error}=await db.from('appointments').select('booking_member_calendar_id,assigned_to').eq('id',appointment.id).eq('company_id',companyId).maybeSingle();if(error)throw error;
 if(!stored?.assigned_to)return appointment;
 if(stored.booking_member_calendar_id){const selected=await db.from('marketing_calendars').select('id,owner_id').eq('id',stored.booking_member_calendar_id).eq('company_id',companyId).maybeSingle();if(selected.error)throw selected.error;if(selected.data?.owner_id===stored.assigned_to)return {...appointment,calendar_id:selected.data.id,assigned_to:stored.assigned_to};}
 const pool=await db.from('marketing_calendars').select('calendar_type,team_calendar_ids,owner_id').eq('id',appointment.calendar_id).eq('company_id',companyId).maybeSingle();if(pool.error)throw pool.error;
 if(pool.data?.calendar_type==='team'){
  // Reassignment can leave a stale reserved-member ID. Resolve from the pool's server-owned membership, never keep the excluded former owner.
  for(const id of pool.data.team_calendar_ids??[]){const candidate=await db.from('marketing_calendars').select('id,owner_id').eq('id',id).eq('company_id',companyId).eq('owner_id',stored.assigned_to).eq('is_active',true).maybeSingle();if(candidate.error)throw candidate.error;if(candidate.data)return {...appointment,calendar_id:candidate.data.id,assigned_to:stored.assigned_to};}
  return {...appointment,calendar_id:null,assigned_to:stored.assigned_to};
 }
 // The CRM assignee may own the opportunity while another person owns the
 // calendar explicitly selected for the appointment. Keep that destination.
 return appointment;
}

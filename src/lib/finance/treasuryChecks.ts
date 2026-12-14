import type { BankMovement } from "./bankWorkspace";

// Solo un indizio. Due pagamenti identici possono essere entrambi legittimi.
export function duplicateCandidates(rows:BankMovement[]) {
  const groups = new Map<string,BankMovement[]>();
  for (const row of rows) {
    const description = row.description?.trim().toLowerCase().replace(/\s+/g," ");
    if (!row.account_id || !row.booking_date || !row.currency || !description || !Number.isFinite(row.amount)) continue;
    const key = JSON.stringify([row.account_id,row.booking_date,row.currency,row.amount,row.transaction_type,description]);
    const group = groups.get(key) ?? [];
    if (!group.some(r=>r.id===row.id)) group.push(row);
    groups.set(key,group);
  }
  return [...groups.values()].filter(g=>g.length>1);
}

const romeHour = new Intl.DateTimeFormat("it-IT",{hour:"2-digit",hourCycle:"h23",timeZone:"Europe/Rome"});
export function nextBankSlot(now:Date) {
  // Cerca le ore locali sulle ore UTC reali, anche nei cambi ora legale/solare.
  const hour = 3600000;
  for(let i=1;i<=24;i++) {
    const slot = new Date((Math.floor(now.getTime()/hour)+i)*hour);
    if ([7,18].includes(Number(romeHour.format(slot)))) return slot;
  }
  return null;
}

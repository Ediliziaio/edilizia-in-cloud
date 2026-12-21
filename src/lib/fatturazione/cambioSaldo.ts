// Importi in centesimi. Il capitale estero è espresso nella stessa unità per totale e quota.
export function cambioSaldo(euro:number,estero:number,quota:number,addebito:number,spese:number){
 if(![euro,estero,quota,addebito,spese].every(n=>Number.isSafeInteger(n)&&n>=0)||
 !euro||!quota||quota>estero||spese>=addebito)return null;
 const lordo=BigInt(euro)*BigInt(quota);
 const storico=Number((lordo*2n+BigInt(estero))/(2n*BigInt(estero)));
 if(!storico)return null;
 return {storico,residuo:euro-storico,differenza:addebito-spese-storico};
}

// One flight booking per ledger line, including group bookings. Amounts are minor units.
export function flightInvoices(state){
 const people=new Map(state.people.map(p=>[p.id,p.name]));
 const moves=new Map(state.movements.map(m=>[m.id,m]));
 const rounds=new Map(state.rotations.map(r=>[r.id,r]));
 const lines=new Map(state.financial.filter(f=>f.bookingId).map(f=>[f.bookingId,f]));
 return state.bookings.filter(b=>b.type==='Flight').map(b=>{
   const round=rounds.get(b.rotationId),line=lines.get(b.id),d=b.details||{};
   const passengers=[...new Set([b.movementId,...(b.members||[])].filter(Boolean))].map(id=>{
     const m=moves.get(id),t=b.travellers?.find(x=>x.movementId===id);
     return {name:people.get(m?.personId)||'—',ref:t?.travelCue||d.travelCue||'',pnr:t?.pnr||d.pnr||''};
   });
   const refs=[...new Set([d.travelCue,...passengers.map(p=>p.ref)].filter(Boolean))];
   const pnrs=[...new Set([d.pnr,...passengers.map(p=>p.pnr)].filter(Boolean))];
   const delta=line&&line.currency===b.currency?line.amount-b.cost:null;
   const status=b.status==='Cancelled'?'cancelled':!line?'missing':line.status==='Reconciled'?'matched':delta!==0?'variance':'pending';
   const search=[round?.date,b.date,b.vendor,b.number,b.reference,b.pic,b.approvalEvidence,d.airline,d.flightNo,d.origin,d.destination,...refs,...pnrs,...passengers.map(p=>p.name),line?.vendor,line?.reference,line?.cue?.passenger,line?.cue?.bookingType,line?.cue?.flightDetails].join(' ').toLowerCase();
   return {b,round,line,passengers,refs,pnrs,delta,status,search};
 }).sort((x,y)=>y.b.date.localeCompare(x.b.date)||String(x.b.number).localeCompare(String(y.b.number)));
}

export function invoiceTotals(rows){
 const totals=new Map();
 function currency(code){
   if(!totals.has(code))totals.set(code,{code,booked:0,invoiced:0,delta:0,compared:0});
   return totals.get(code);
 }
 for(const {b,line,delta,status} of rows){
   if(status==='cancelled')continue;
   const entry=currency(b.currency);
   entry.booked+=b.cost;
   if(!line)continue;
   currency(line.currency).invoiced+=line.amount;
   if(delta!==null){entry.delta+=delta;entry.compared++;}
 }
 return [...totals.values()];
}

// Group bookings contribute one linked ledger line to each passenger's view.
export function plannerInvoices(state){
 const ledger=new Map(state.financial.filter(f=>f.bookingId).map(f=>[f.bookingId,f]));
 const groups=new Map();
 for(const booking of state.bookings){
   if(booking.status==='Cancelled'||!['Flight','Hotel','Transportation'].includes(booking.type))continue;
   const line=ledger.get(booking.id);
   const status=!line?.reference?.trim()?'missing':line.status==='Reconciled'?'matched':'pending';
   for(const id of new Set([booking.movementId,...(booking.members||[])].filter(Boolean))){
     if(!groups.has(id))groups.set(id,[]);
     groups.get(id).push({booking,line,status});
   }
 }
 return movement=>['Flight','Hotel','Transportation'].map(type=>{
   const items=(groups.get(movement.id)||[]).filter(({booking})=>booking.rotationId===movement.rotationId&&booking.type===type);
   const status=!items.length?'none':items.some(x=>x.status==='missing')?'missing':items.some(x=>x.status==='pending')?'pending':'matched';
   return {type,status,items};
 });
}

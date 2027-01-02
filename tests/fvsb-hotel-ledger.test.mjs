import test from 'node:test';
import assert from 'node:assert/strict';
import {planHotels} from '../lib/fvsb-hotel-ledger.mjs';
import {emptyFvsb,applyFvsb} from '../lib/fvsb-model.mjs';
function set(r,i,v){
  r.values[i]={...r.values[i],userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}};
}
function setup(){
  let state=emptyFvsb();
  function save(action,input){
    const result=applyFvsb(state,{action,input},{actor:'test',now:'2027-01-01T00:00:00Z',id:()=>crypto.randomUUID()});
    state=result.state;return result.result.id;
  }
  const personId=save('person',{name:'Demo One',classification:'Crew',nationality:'Thai',company:'FVSB'});
  const rotationId=save('rotation',{date:'2027-01-08'});
  const movementId=save('movement',{rotationId,personId,direction:'Inbound',services:['Hotel']});
  save('booking',{rotationId,movementId,type:'Hotel',date:'2027-01-06',status:'Planned',vendor:'Hotel Test',
    details:{bookingType:'Training',checkIn:'2027-01-06',checkOut:'2027-01-07',inTime:'15:00',outTime:'06:00'}});
  const sheets=['JAN','FEB'].map((title,sheetId)=>{
    const rowData=Array.from({length:8},()=>({values:[]}));
    'No.|Booking type|Document No.|Document Date|Hotel name|Crew name|Check In|Check Out|Currency|Amount|Taxes|Total|Status'.split('|').forEach((v,i)=>set(rowData[2],i,v));
    return {properties:{title,sheetId,gridProperties:{rowCount:8}},data:[{rowData}]};
  });
  function sync(){
    const result=planHotels(state,sheets);
    state=result.state;
    for(const {updateCells:u} of result.requests){
      const {sheetId,rowIndex,columnIndex:i}=u.start;
      assert.ok(i!==0&&i!==11);
      const row=sheets[sheetId].data[0].rowData[rowIndex];
      for(const field of u.fields.split(','))(row.values[i]??={})[field]=u.rows[0].values[0][field];
    }
    return result;
  }
  const row=sheets[0].data[0].rowData[3];
  assert.equal(sync().review,0);
  return {sync,row,save,sheets,get state(){return state;}};
}
test('hotel types and invoice amounts round trip and conflict protection',()=>{
  const t=setup(),r=t.row;
  assert.equal(r.values[1].userEnteredValue.stringValue,'Training');
  assert.equal(t.sync().requests.length,0);
  set(r,1,'VISA');set(r,2,'001');set(r,3,46393);set(r,9,100.25);set(r,10,7);
  assert.equal(t.sync().review,0);
  assert.equal(t.state.bookings[0].details.bookingType,'VISA');
  const f=t.state.financial[0];assert.equal(f.amount,10725);
  t.save('financial',{...f,serviceInvoice:true,bookingType:'Service Eng.'});
  assert.equal(t.state.bookings[0].details.bookingType,'Service Eng.');
  t.sync();assert.equal(r.values[1].userEnteredValue.stringValue,'Service Eng.');
  set(r,1,'Training');t.state.bookings[0].details.bookingType=t.state.financial[0].bookingType='Crew change';
  assert.equal(t.sync().review,1);assert.equal(t.state.financial[0].bookingType,'Crew change');
});
test('cross-month edits move a linked stay once and preserve the template',()=>{
  const t=setup(),r=t.row;
  for(const i of [6,7])set(r,i,r.values[i].userEnteredValue.numberValue+31);
  assert.equal(t.sync().review,0);assert.equal(t.state.bookings[0].details.checkIn,'2027-02-06');
  assert.equal(t.state.bookings[0].details.inTime,'15:00');
  assert.equal(t.sync().requests.length,0);
  assert.ok(!r.values[4].note);
});

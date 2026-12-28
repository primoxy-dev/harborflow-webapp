import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plannerRows,syncPlanner} from '../lib/fvsb-planner-sheet.mjs';
const schedule={months:['2027-02'],revision:'2027-01-30',people:Array.from({length:40},(_,i)=>({
  name:'=NAME'+i,personId:'p'+i,company:'Demo',position:'Test',slot:1+Math.floor(i/2),phone:'PRIVATE',
  entries:{'2027-02-01':'HO','2027-02-02':1}
}))};
test('order, overrides, archive, short months and limited fields',()=>{
  const [jan,feb]=plannerRows({schedule:{...schedule,archivedMonths:{'2027-01':schedule}},
    manual:[{date:'2027-02-01',personId:'p0',direction:'Outbound'}],hoDirection:'Inbound'});
  assert.equal(jan.startRowIndex,1);
  assert.equal(feb.startRowIndex,41);
  assert.equal(feb.rows.length,40);
  assert.deepEqual(feb.rows[0].values[1].userEnteredValue,{stringValue:'=NAME0'});
  assert.equal(feb.rows[0].values[4].userEnteredValue.stringValue,'HI');
  assert.equal(feb.rows[39].values[4].userEnteredValue.stringValue,'HO');
  assert.equal(feb.rows[0].values[5].userEnteredValue.numberValue,1);
  assert.deepEqual(feb.rows[0].values[34],{});
  assert.ok(!JSON.stringify(feb).includes('PRIVATE'));
  assert.throws(()=>plannerRows({schedule:{...schedule,people:schedule.people.slice(1)}}));
});
test('only write to designated tab, atomic update',async()=>{
  let batch;
  const env={FVSB_PLANNER_SHEET:'planner',FVSB_KANTARY_SYNC:'{"sheet":"hotel"}'};
  const run=marker=>syncPlanner({query:async()=>[{schedule}]},env,async config=>{
    assert.equal(config.sheet,'planner');
    return {read:async()=>[{properties:{sheetId:42,gridProperties:{rowCount:481}},
      data:[{rowData:[{values:[{formattedValue:marker}]}]}]}],write:async r=>{batch=r;}};
  });
  await assert.rejects(run('wrong'));
  assert.equal(batch,undefined);
  await run('FVSB_PLANNER_2027_V1');
  assert.equal(batch.length,2);
  assert.ok(batch.every(r=>r.updateCells.start.sheetId===42));
});

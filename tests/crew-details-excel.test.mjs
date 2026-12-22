import test from 'node:test';
import assert from 'node:assert/strict';
import {crewHeaders,parseCrewSheet,compareCrew,mergeCrew} from '../lib/crew-details-excel.mjs';

const parse=(...rows)=>parseCrewSheet(rows.map((values,i)=>({line:i+1,values})));
const roster=[['1','Alex Example','Master','1','Jan','1990','36','BKK','Bangkok','0810000000','demo@example.org']];
test('crew spreadsheet supports existing A–K columns and merged DOB headings',()=>{
  assert.deepEqual(parse(crewHeaders,...roster),roster);
  const header=['NO.','NAME','RANK','DOB','','','AGE','Nearest Airport','RESIDENCE','CONTACT NO.','EMAIL'];
  assert.deepEqual(parse(['Title'],header,...roster),roster);
  assert.throws(()=>parse(header,['1','Alex','Captain','29','Feb','2025']),/วันเกิด/);
});
test('serial dates and rearranged columns import without losing zeroes',()=>{
  const [row]=parse(['Name','Contact No.','Date of birth'],['Alex','0810000000','32874']);
  assert.deepEqual(row.slice(3,6),['1','Jan','1990']);
  assert.equal(row[9],'0810000000');
});
test('partial edits match names and require opt-in for new crew',()=>{
  const rows=parse(['Name','Email','Nearest Airport'],['  ALEX   EXAMPLE ','','DMK'],['Other','other@example.org','']);
  const changes=compareCrew(roster,rows);
  assert.deepEqual(changes[0].fields,[7]);
  const saved=mergeCrew(roster,changes);
  assert.equal(saved.length,1);
  assert.equal(saved[0][7],'DMK');
  assert.equal(saved[0][10],roster[0][10]);
  assert.equal(roster[0][7],'BKK');
  changes[1].selected=true;
  assert.equal(mergeCrew(roster,changes).length,2);
});
test('ambiguous names and oversized rosters cannot be saved',()=>{
  assert.throws(()=>compareCrew(roster,[...roster,...roster]),/ซ้ำ/);
  assert.throws(()=>compareCrew([...roster,...roster],roster),/ซ้ำ/);
  assert.throws(()=>mergeCrew(Array(500).fill(roster[0]),[{after:roster[0],selected:true}]),/500/);
  assert.equal(parse(['NAME','Company','Position'],['Guest','Example','Engineer']),null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {compareFvsbSchedules,openWorkbookZip,parseFvsbRows} from '../fpso-schedule.mjs';

const february = (Date.UTC(2026,1,1) - Date.UTC(1899,11,30)) / 86400000;
const row = (...cells) => new Map(cells);
const workbook = (crew = 'Example crew', movementColumn = 8) => [
  row([5,february]),
  new Map(Array.from({length:28},(_, index) => [index+5,index+1])),
  row([2,'Name'],[3,'Company'],[4,'Position']),
  row([2,'MEDCO ENERGI OPERATIONS PERSONNEL']),
  row([2,'Other group'],[11,'HO']),
  row([2,'REGULAR  FVSB  OPERATIONS PERSONNEL']),
  row([2,crew],[movementColumn,' HO '],[9,'HI'],[13,3]),
  row([2,'REGULAR SODEXO PERSONNEL']),
  row([2,'Another group'],[12,'HI'])
];

test('parses only HO and HI from the FVSB section on their worksheet dates', async () => {
  const schedule = await parseFvsbRows(workbook());
  assert.deepEqual(schedule.months,['2026-02']);
  assert.deepEqual(Object.keys(schedule.rounds).sort(),['2026-02-04','2026-02-05']);
  assert.equal(schedule.rounds['2026-02-04'].up,1);
  assert.equal(schedule.rounds['2026-02-05'].down,1);
  assert(!JSON.stringify(schedule).includes('Example crew'));
});

test('compares moved rounds and same-count roster changes across revisions', async () => {
  const previous = await parseFvsbRows(workbook());
  const current = await parseFvsbRows(workbook('Different crew',10));
  assert.deepEqual(compareFvsbSchedules(previous,current),{
    '2026-02-04':'removed','2026-02-05':'updated','2026-02-06':'added'
  });
  assert.deepEqual(compareFvsbSchedules(current,current),{});
  assert.deepEqual(compareFvsbSchedules(previous,{months:['2026-03'],rounds:{}}),{});
});

test('rejects incomplete headers and invalid workbook archives', async () => {
  const rows = workbook();
  rows[1].delete(12);
  await assert.rejects(parseFvsbRows(rows),/คอลัมน์วันที่/);
  assert.throws(() => openWorkbookZip(new ArrayBuffer(3)),/เปิดไฟล์/);
});

test('optionally returns exact personnel names, positions and numeric day cells', async () => {
  const rows = workbook('Example <Crew>');
  rows[6].set(1,1);
  rows[6].set(3,'FVSB');
  rows[6].set(4,'Deck Officer');
  rows.splice(7,0,row([2,'Relief Crew'],[9,'HI']),row([1,2],[2,'Next Pair']));
  const schedule = await parseFvsbRows(rows,false,{includePeople:true});
  assert.deepEqual(schedule.people,[
    {name:'Example <Crew>',company:'FVSB',position:'Deck Officer',slot:1,
      entries:{'2026-02-04':'HO','2026-02-05':'HI','2026-02-09':3}},
    {name:'Relief Crew',company:'FVSB',position:'Deck Officer',slot:1,entries:{'2026-02-05':'HI'}},
    {name:'Next Pair',company:'FVSB',position:'Deck Officer',slot:2,entries:{}}
  ]);
  assert.equal(schedule.rounds['2026-02-05'].down,2);
  assert.deepEqual(schedule.rounds,(await parseFvsbRows(rows)).rounds);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { JOB_STATUSES, canEditJob, canEditService, canPeople, fieldConflicts, permission, publicJob, publicService, validateJob, validateService } from '../lib/operations.mjs';

test('Job statuses match the operations accounting workflow', () => {
  assert.deepEqual(JOB_STATUSES, ['Arrived', 'Awaiting Customer PO', 'Cancelled', 'Invoiced', 'Open', 'Ops Closed/Awaiting Invoices', 'Partial Invoiced', 'Ready For DA', 'Sailed']);
  assert.equal(validateJob({ status: 'Open', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-10-15T23:45' }), null);
  assert.match(validateJob({ status: 'Arrived', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-10-15T23:45' }), /Job No./);
  assert.equal(validateJob({ status: 'Sailed', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-10-15T23:45', jobNo: 'TEST-1', principal: 'Fictional', pic: 'primoxy-dev' }), null);
});

test('vessel type is validated for the calendar icon', () => {
  const base = { status: 'Open', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-10-15T23:45' };
  assert.equal(validateJob({ ...base, vesselType: 'LNG/LPG Carrier' }), null);
  assert.match(validateJob({ ...base, vesselType: 'Unknown warship' }), /vessel type/i);
});

test('OneDrive folder links require HTTPS and stay out of the public Job response', () => {
  const base = { status: 'Open', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-10-15T23:45' };
  for (const link of ['https://1drv.ms/f/synthetic', 'https://demo-my.sharepoint.com/personal/demo/Documents/Job', 'https://onedrive.live.com/?id=demo', '']) {
    const data = { ...base, oneDriveFolderUrl: link };
    assert.equal(validateJob(data), null);
    assert.equal('oneDriveFolderUrl' in publicJob({ id: 'j1', data }).data, false);
  }
  for (const link of ['https://demo.sharepoint.com.invalid/Job', 'http://onedrive.live.com/', 'https://user@onedrive.live.com/', 'javascript:alert(1)']) {
    assert.match(validateJob({ ...base, oneDriveFolderUrl: link }), /OneDrive folder link/);
  }
});

test('Draft may omit Job No.; Planned and Confirmed enforce milestones', () => {
  assert.equal(validateJob({ status: 'Draft' }), null);
  assert.match(validateJob({ status: 'Planned', vessel: 'Demo' }), /Vessel, port and ETA/);
  assert.match(validateJob({ status: 'Confirmed', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-09-24T08:00' }), /Job No./);
  assert.equal(validateJob({ status: 'Confirmed', vessel: 'Demo', port: 'Map Ta Phut', eta: '2026-09-24T08:00', jobNo: 'TEST-1', principal: 'Fictional', pic: 'primoxy-dev' }), null);
  assert.match(validateJob({ status: 'Draft', eta: 'not-a-date' }), /Invalid date/);
});

test('restricted or unverified service needs a reason or terminal confirmation before work', () => {
  const base = { type: 'Fresh Water', status: 'Not Started' };
  assert.equal(validateService(base), null);
  assert.match(validateService({ ...base, planConfirmed: true }), /Terminal confirmation/);
  assert.equal(validateService({ ...base, planConfirmed: true, restrictionReason: 'Trial exception' }), null);
  assert.match(validateService({ ...base, actualStart: '2026-09-24T08:00' }), /Terminal confirmation/);
});

test('field conflict lists original, shared and local; unrelated field does not conflict', () => {
  assert.deepEqual(fieldConflicts({ eta: 'B', etd: 'X' }, { eta: 'A' }, { eta: 'C' }), [{ field: 'eta', original: 'A', shared: 'B', local: 'C' }]);
  assert.deepEqual(fieldConflicts({ eta: 'B', etd: 'X' }, { etd: 'X' }, { etd: 'Y' }), []);
  assert.deepEqual(fieldConflicts({ details: { quantity: '20', unit: 'MT' } }, { details: { unit: 'MT' } }, { details: { unit: 'Tonnes' } }), []);
  assert.equal(fieldConflicts({ details: { quantity: '20' } }, { details: { quantity: '10' } }, { details: { quantity: '30' } })[0].field, 'details.quantity');
});

test('a legacy null vessel type does not conflict with the blank value shown in the editor', () => {
  assert.deepEqual(fieldConflicts({ vesselType: null }, { vesselType: '' }, { vesselType: 'Oil/Chemical Tanker' }), []);
  assert.equal(fieldConflicts({ vesselType: 'Bulk Carrier' }, { vesselType: '' }, { vesselType: 'Oil/Chemical Tanker' })[0].field, 'vesselType');
});

test('PIC alone never grants editing; Crew and Visitor grants are independent', () => {
  const job = { data: { pic: 'alice' } }, service = { data: { pic: 'bob' } };
  assert.equal(canEditJob({ role: 'viewer' }, 'alice', job), false);
  assert.equal(canEditJob({ role: 'editor' }, 'alice', job), true);
  assert.equal(canEditService({ role: 'editor' }, 'bob', job, service), true);
  assert.equal(canEditService({ role: 'viewer' }, 'bob', job, service), false);
  assert.equal(canPeople({ crewView: true, visitorView: false }, 'crew'), true);
  assert.equal(canPeople({ crewView: true, visitorView: false }, 'visitor'), false);
  assert.equal(canPeople({ crewView: true, crewEdit: false }, 'crew', true), false);
});

test('non-owner grant lookup uses Neon 1.x query API', async () => {
  const sql = Object.assign(() => { throw Error('Legacy call API must not be used'); }, {
    query: async (query, params) => {
      assert.match(query, /operation_grants/);
      assert.deepEqual(params, ['alice']);
      return [{ role: 'viewer', crew_view: false, crew_edit: false, visitor_view: true, visitor_edit: false }];
    }
  });
  assert.deepEqual(await permission('alice', sql), { role: 'viewer', crewView: false, crewEdit: false, visitorView: true, visitorEdit: false });
});

test('anonymous read model never returns free-text, person, supplier or financial fields', () => {
  const job = publicJob({ id: 'j1', data: { jobNo: 'TEST-1', vessel: 'Demo', vesselType: 'Container Ship', port: 'Map Ta Phut', principal: 'Fictional', eta: '2026-09-25T08:00', etd: '2026-09-26T08:00', status: 'Planned', pic: 'alice', notes: 'private', terminalStays: [{ contact: 'private' }] } });
  const service = publicService({ id: 's1', job_id: 'j1', seq: 1, data: { type: 'Crew Change', status: 'Not Started', plannedStart: '', plannedEnd: '', actualStart: '', actualEnd: '', description: 'private', supplier: 'private', details: { passport: 'private' }, checklist: [{ text: 'private' }] } });
  assert.deepEqual(Object.keys(job.data).sort(), ['eta','port','status','vessel','vesselType']);
  assert.deepEqual(Object.keys(service.data).sort(), ['status','type']);
  assert.doesNotMatch(JSON.stringify({ job, service }), /private|passport|alice|Fictional|TEST-1/);
});

test('Travel UI keeps only planned times and includes route and passenger/cargo details', async () => {
  const source = await import('node:fs/promises').then(fs => fs.readFile(new URL('../operations.js', import.meta.url), 'utf8'));
  assert.match(source, /Planned departure/);
  assert.match(source, /Planned arrival/);
  assert.match(source, /Passengers \/ cargo/);
  assert.match(source, /data-place-search/);
  assert.match(source, /scheduleTripPlaceSearch/);
  assert.match(source, /data-open-time-picker/);
  assert.match(source, /data-time-hour/);
  assert.match(source, /type="date" data-trip-date="\$\{name\}"/);
  assert.match(source, /name="cargoItems"/);
  assert.match(source, /hfo-route-places/);
  assert.match(source, /hfoTripMap/);
  assert.doesNotMatch(source.slice(source.indexOf('function tripForm()'), source.indexOf('async function mapApi')), /Actual departure|Actual arrival/);
});

test('New Port Call ETA and ETD expose a manual field and a 00-23 picker', async () => {
  const source = await import('node:fs/promises').then(fs => fs.readFile(new URL('../operations.js', import.meta.url), 'utf8'));
  assert.match(source, /data-job-time=/);
  assert.match(source, /clockOptions\(24/);
  assert.match(source, /data-open-time-picker/);
  assert.match(source, /Hour, 00 to 23/);
});


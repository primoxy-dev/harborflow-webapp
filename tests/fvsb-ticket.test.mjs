import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketFields} from '../lib/fvsb-ticket.mjs';
import {composeRotationEmail,emailTemplatesByStep,emailTemplates} from '../lib/fvsb-mail.mjs';

test('extract a single flight and its references from selectable ticket text',()=>{
 assert.deepEqual(ticketFields('Travel Cue Ref. TC-096-01\nPNR: DEM001\nFD 3523 BFV DMK 0830 0925'),{
   flightNo:'FD3523',origin:'BFV',destination:'DMK',time:'08:30',arrivalTime:'09:25',pnr:'DEM001',travelCue:'TC-096-01'
 });
 assert.deepEqual(ticketFields('PNR DEM001 PNR DEM002 FD3523 BFV DMK 0830 0925 FD3521 BFV DMK 1540 1630'),{});
});
test('flight supplier drafts include a separate reconfirmation request',()=>{
 assert.deepEqual(emailTemplatesByStep[4].filter(id=>emailTemplates[id].role==='flight'),['flight-request','flight-reconfirm','flight-issue']);
 const draft=composeRotationEmail({template:'flight-reconfirm',rotationDate:'2026-12-15',contacts:[{workflowRole:'flight',email:'demo@example.org'}]});
 assert.match(draft.body,/reconfirm the latest fare/);
 assert.match(draft.to,/demo@example.org/);
});

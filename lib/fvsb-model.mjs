import {isHotel,hotelLabels} from './fvsb-hotel.mjs';
import {mergeRoster,resolveHO,rosterDiff,plannerNumbers,allocate} from './fvsb-planning.mjs';
import {emergencyWorkflow,preparationChecklist,serviceWorkflow,thaiInboundCrewChecklist,trueVisionsWorkflow,workflowContacts} from './fvsb-workflows.mjs';
import {quoteChoices,isCrewManifest,manifestDirection,emailTemplates,emailTemplatesByStep,joiningTemplate} from './fvsb-mail.mjs';
import {flightOptionsFromText,flightTickets} from './fvsb-service-flow.mjs';
import {mailRecipientAddresses} from './mail-recipients.mjs';

export const statuses = ['Not Started','In Progress','Waiting for External','Confirmed','Completed','Blocked','Cancelled','Not Applicable'];
export const movementTypes = ['Inbound','Outbound'];
export const personnelTypes = ['Crew','Visitor','SE'];
export const invoiceBookingTypes = ['Crew change','Training','Service Eng.','VISA'];
import {programs,examLimit} from './fvsb-medical.mjs';
export const serviceTypes = ['Flight','Hotel','Transportation','Meals','Training','Medical','Visa','Work Permit','Other'];
export const phases = ['Received','Planned','Services','Ready','Executed','Reconciliation','Closed'];
export const rotationFlow = [
  {title:'รับและอัปโหลด Excel',note:'ตรวจฉบับล่าสุด · ปกติรับเช้าจันทร์และพฤหัสบดี'},
  {title:'สร้างหรืออัปเดตรอบตามวันที่',note:'รอบเฮลิคอปเตอร์ปกติวันอังคารและศุกร์'},
  {title:'ตรวจรายชื่อขึ้น–ลงเรือ',note:'HO / HI · ตรวจรายชื่อ Inbound และ Outbound'},
  {title:'สร้าง Checklist ประจำรอบ',note:'ตรวจผู้รับผิดชอบ วันครบกำหนด และเอกสาร'},
  {title:'จัดบริการและติดตาม',note:'เที่ยวบิน โรงแรม รถรับส่ง อาหาร อบรม และตรวจสุขภาพ'},
  {title:'Checklist บังคับและหลักฐานครบหรือยัง?',note:'ตรวจรายการที่ใช้กับบุคลากรในรอบ'},
  {title:'ดำเนินการขึ้น–ลงเรือ',note:'บันทึกผลการดำเนินงาน · Executed'},
  {title:'กระทบยอดค่าใช้จ่าย',note:'เทียบรายการจองกับใบแจ้งหนี้และเลขอ้างอิง'},
  {title:'ปิดรอบและเก็บประวัติ',note:'เปลี่ยนเป็น Closed เมื่อกระทบยอดครบ'}
];
export const flowForRotation = rotation => rotationFlow.map((step,index)=>rotation.flowSteps?.[index] || step);
export const defaultPolicy = {
  receiveDays:[1,4],receiveTime:'09:00',rotationDays:[2,5],flightConfirmDays:7,flightResetMonth:1,
  thaiOffsignTime:'15:00',foreignDepartureDays:1,renewalMonths:4,visitorPermit:true,
  offsignDispatchDays:[2,4],permitValidityMonths:12,permitFollowupDays:90,permitUrgentDays:30,
  verifyNationality:true,foreignCrewDocuments:['Visa','Work Permit'],
  inboundCompany:'MEDCO',inboundHotel:'Kantary Hotel',outboundCompany:'GAC',mealsCompany:'GAC',
  outboundMealAllowance:true,thaiMealLimit:100000,excludeAlcohol:true,vesselName:'Bualuang',
  outboundHotels:['สินธร','Park 9','Best Western DMK'],foreignHotel:'Park 9',
  mealPolicies:[{nationality:'*',direction:'Inbound',classification:'Crew',required:true}],
  trueVisionsEnabled:true,trueVisionsMonth:4,trueVisionsDay:1,trainingReferenceContact:'Komathi',trainingConsolidation:true,
  medicalAlerts:[90,60,30],hoDirection:'Inbound',hiDirection:'Outbound'
};
const defaults = () => structuredClone(defaultPolicy);
export const emptyFvsb = () => ({
  policy:defaults(),schedule:null,people:[],rotations:[],movements:[],tasks:[],bookings:[],
  contacts:[],documents:[],financial:[],recurring:[],emergencies:[],emailDrafts:[],flightCounters:{}
});

export class FvsbError extends Error {}
const fail = message => { throw new FvsbError(message); };
const text = (value,max=180) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const required = (value,label,max) => text(value,max) || fail(label+' is required');
const choice = (value,values,label) => values.includes(value) ? value : fail('Invalid '+label);
const one = (records,id,label) => records.find(row=>row.id === id) || fail(label+' was not found');
const integer = (value,min,max,label) => Number.isInteger(value) && value >= min && value <= max ? value : fail('Invalid '+label);
const key = value => text(value,300).normalize('NFKC').replace(/\s+/g,' ').toUpperCase();
const personKey = (name,company) => JSON.stringify([key(name),key(company)]);
const dateValid = value => /^20\d{2}-\d{2}-\d{2}$/.test(value || '') &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const date = (value,label,optional=false) => (optional && !value) || dateValid(value) ? (value || '') : fail('Invalid '+label);
const clock = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '');
const limitList = (value,max,label) => Array.isArray(value) && value.length <= max ? value : fail('Invalid '+label);
const day = 86400000;
const offset = (value,n) => new Date(Date.parse(value)+n*day).toISOString().slice(0,10);
const minusMonths = (value,n) => {
  const original = new Date(value);
  const y = original.getUTCFullYear(), m = original.getUTCMonth()-n;
  const max = new Date(Date.UTC(y,m+1,0)).getUTCDate();
  return new Date(Date.UTC(y,m,Math.min(original.getUTCDate(),max))).toISOString().slice(0,10);
};
const ended = task => task.status === 'Cancelled' || task.status === 'Not Applicable';
const satisfied = task => task.compliance ? task.status === 'Completed' : ['Completed','Confirmed'].includes(task.status);
const preparing = task => task.preparation && task.mandatory && !task.withdrawn;
const writableRotation = (s,id) => {
  const r = one(s.rotations,id,'Rotation');
  if (r.phase === 'Closed') fail('The rotation is closed');
  return r;
};
const taskOpen = task => !task.withdrawn && !ended(task) && !satisfied(task);
const codeSet = ['HO','HI'];
const thai = nationality => ['TH','THA','THAI','THAILAND','ไทย'].includes(key(nationality));
const immutable = rotation => ['Executed','Reconciliation','Closed'].includes(rotation.phase);
const isPermit = kind => ['Visa','Work Permit','Urgent Work Permit'].includes(kind);
const contactFor = (state,role) => state.contacts.find(contact=>contact.workflowRole===role)?.id || '';
const attached = (state,task) => state.documents.some(doc=>doc.taskId===task.id && doc.file);
const workflowPolicy = state => ({...defaultPolicy,...state.policy});
const weekDay = value => new Date(value).getUTCDay();
const leadDispatch = (value,days) => {
  if (!days?.length) return value;
  for (let i=0;i<7;i++) if (days.includes(weekDay(offset(value,-i)))) return offset(value,-i);
  return value;
};
export function flightPlan(policy,rotationDate,movement,person) {
  const outbound=movement.direction==='Outbound';
  const foreign=outbound && person.nationality && !thai(person.nationality);
  const delay=outbound ? person.offsignDelay ?? (foreign?policy.foreignDepartureDays:0) : 0;
  const travelDate=movement.exceptions.travelDate || offset(rotationDate,delay);
  const departureAfter=movement.exceptions.departureAfter || (outbound && thai(person.nationality) && travelDate===rotationDate?policy.thaiOffsignTime:'');
  const confirmBy=offset(travelDate,-policy.flightConfirmDays);
  const ticketBy=outbound?leadDispatch(rotationDate,policy.offsignDispatchDays):confirmBy;
  return {travelDate,departureAfter,confirmBy,ticketBy,manifestBy:outbound?ticketBy:rotationDate};
}
function complianceEvidence(s,task,rotationDate) {
  if (!task.compliance) return true;
  const personId=s.movements.find(m=>m.id===task.movementId)?.personId;
  return s.documents.some(doc=>task.evidence
    ? doc.kind===task.evidence && doc.personId===personId && doc.expiry>=rotationDate
    : doc.taskId===task.id && doc.file);
}

export function readiness(s,rotationId) {
  return evaluateReadiness(s,rotationId,s.tasks.filter(t=>t.rotationId===rotationId),new Map(s.tasks.map(t=>[t.id,t])));
}

// Reuse the dependency index only within a single immutable render.
export function readinessForList(s){
  const byId=new Map(),groups=new Map();
  for(const t of s.tasks){
    byId.set(t.id,t);
    if(!groups.has(t.rotationId))groups.set(t.rotationId,[]);
    groups.get(t.rotationId).push(t);
  }
  return rotationId=>evaluateReadiness(s,rotationId,groups.get(rotationId)||[],byId);
}
function evaluateReadiness(s,rotationId,tasks,byId){
  const mandatory = tasks.filter(task=>preparing(task) && (!ended(task) || task.compliance || task.requiresAttachment));
  const rotationDate = s.rotations.find(r=>r.id===rotationId)?.date || '';
  const resolved=new Map();
  const cleared=task=>{
    if (resolved.has(task.id)) return resolved.get(task.id);
    const ok=(!task.nationalityReview && satisfied(task) && complianceEvidence(s,task,rotationDate) &&
      (!task.requiresAttachment || attached(s,task))) &&
      task.dependencies.every(id=>{
        const dependency=byId.get(id);
        return dependency && (dependency.withdrawn || (!dependency.compliance && ended(dependency)) || cleared(dependency));
      });
    resolved.set(task.id,ok);
    return ok;
  };
  const pending = mandatory.filter(task=>!cleared(task));
  const active=s.movements.filter(m=>m.rotationId===rotationId&&m.active);
  const r=s.rotations.find(row=>row.id===rotationId);
  const hasPeople=active.length>0&&active.every(m=>!['Standby','No-show'].includes(m.outcome)&&(!r?.flights?.length||m.flightId));
  return {ready:hasPeople && pending.length===0,done:mandatory.length-pending.length,total:mandatory.length,pending:pending.map(t=>t.id)};
}

export function actionsRequired(s,today) {
  const expiryByPerson=new Map();
  for (const doc of s.documents.filter(item=>item.expiry)) {
    const group=doc.personId ? doc.personId+':'+doc.kind : doc.id;
    if (!expiryByPerson.has(group) || expiryByPerson.get(group).expiry<=doc.expiry) expiryByPerson.set(group,doc);
  }
  const policy=workflowPolicy(s);
  return {
    tasks:s.tasks.filter(t=>taskOpen(t) && (t.status==='Blocked' || (t.due && t.due<=today) || (t.followUp && t.followUp<=today)))
      .sort((a,b)=>(b.status==='Blocked')-(a.status==='Blocked') || (a.due || '9999').localeCompare(b.due || '9999')),
    expiries:[...expiryByPerson.values()].filter(d=>d.expiry<=minusMonths(today,-policy.renewalMonths) ||
      isPermit(d.kind) && d.expiry<=offset(today,policy.permitFollowupDays))
      .sort((a,b)=>a.expiry.localeCompare(b.expiry)).map(doc=>({...doc,alert:documentAlert(policy,doc.expiry,today)})),
    flights:s.rotations.filter(r=>!immutable(r)).flatMap(r=>flightWarnings(s,r,today))
  };
}
export function documentAlert(policy,expiry,today) {
  const days=Math.round((Date.parse(expiry)-Date.parse(today))/day);
  if (days<0) return 'Expired';
  if (days<=(policy.permitUrgentDays ?? defaultPolicy.permitUrgentDays)) return 'Urgent';
  if (days<=(policy.permitFollowupDays ?? defaultPolicy.permitFollowupDays)) return 'Follow up';
  return 'Renewal window';
}
export function flightWarnings(s,r,today) {
  const p=workflowPolicy(s);
  return s.movements.filter(m=>m.rotationId===r.id && m.active && !m.flightMode && m.services.includes('Flight') && !m.exceptions.skipServices.includes('Flight')).flatMap(m=>{
    const person=s.people.find(person=>person.id===m.personId);
    const plan=flightPlan(p,r.date,m,person);
    const received=r.intake?.[m.direction==='Inbound'?'inbound':'outbound'];
    const booked=s.bookings.some(b=>b.movementId===m.id && b.type==='Flight' && ['Confirmed','Completed'].includes(b.status));
    const lateList=received && received>plan.confirmBy;
    const confirmationDue=!booked && today>plan.confirmBy && today<=plan.travelDate;
    return lateList || confirmationDue ? [{rotationId:r.id,date:r.date,movementId:m.id,personId:person.id,received,confirmBy:plan.confirmBy,lateList:Boolean(lateList)}] : [];
  });
}

function validatePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid policy');
  const p = {...defaults(),...input};
  const allowed = Object.keys(defaultPolicy);
  if (Object.keys(input).some(k=>!allowed.includes(k))) fail('Unknown policy field');
  for (const field of ['receiveDays','rotationDays','offsignDispatchDays']) {
    p[field] = [...new Set(limitList(p[field],7,field).map(v=>integer(v,0,6,field)))];
  }
  for (const field of ['receiveTime','thaiOffsignTime']) if (!clock(p[field])) fail('Invalid '+field);
  for (const field of ['inboundCompany','inboundHotel','outboundCompany','mealsCompany','trainingReferenceContact','vesselName']) p[field]=required(p[field],field);
  for (const field of ['visitorPermit','verifyNationality','trueVisionsEnabled','trainingConsolidation','outboundMealAllowance','excludeAlcohol']) if (typeof p[field]!=='boolean') fail('Invalid '+field);
  p.medicalAlerts=[...new Set(limitList(p.medicalAlerts||[90,60,30],12,'medical alerts').map(v=>integer(v,1,365,'days')))];
  p.outboundHotels=[...new Set(limitList(p.outboundHotels,20,'outbound hotel options').map(hotel=>required(hotel,'Hotel name')))];
  p.foreignHotel=text(p.foreignHotel);
  p.thaiMealLimit=integer(p.thaiMealLimit,0,1e8,'Thai meal limit');
  p.permitValidityMonths=integer(p.permitValidityMonths,1,60,'default permit validity months');
  p.permitFollowupDays=integer(p.permitFollowupDays,0,365,'permit follow-up days');
  p.permitUrgentDays=integer(p.permitUrgentDays,0,p.permitFollowupDays,'urgent permit days');
  p.foreignCrewDocuments=[...new Set(limitList(p.foreignCrewDocuments,2,'foreign crew document policy')
    .map(v=>choice(v,['Visa','Work Permit'],'document type')))];
  p.flightConfirmDays=integer(p.flightConfirmDays,0,90,'flight confirmation days');
  p.flightResetMonth=integer(p.flightResetMonth,1,12,'flight reset month');
  p.foreignDepartureDays=integer(p.foreignDepartureDays,0,14,'foreign departure days');
  p.renewalMonths=integer(p.renewalMonths,0,24,'document renewal months');
  p.trueVisionsMonth=integer(p.trueVisionsMonth,1,12,'renewal month');
  p.trueVisionsDay=integer(p.trueVisionsDay,1,28,'renewal day');
  p.hoDirection=choice(p.hoDirection,movementTypes,'HO direction');
  p.hiDirection=choice(p.hiDirection,movementTypes.filter(d=>d!==p.hoDirection),'HI direction');
  p.mealPolicies = limitList(p.mealPolicies,100,'meal policies').map(rule=>{
    if (typeof rule?.required !== 'boolean') fail('Invalid meal requirement');
    return {nationality:required(rule.nationality,'Nationality'),direction:choice(rule.direction,[...movementTypes,'*'],'movement'),
      classification:choice(rule.classification,[...personnelTypes,'*'],'classification'),required:rule.required};
  });
  return p;
}

export function hotelPolicy(p,m,person) {
  const inbound=m.direction==='Inbound' && person.classification==='Crew';
  const foreign=Boolean(person.nationality && !thai(person.nationality));
  return {roomPayer:inbound?p.inboundCompany:p.outboundCompany,mealPayer:p.mealsCompany,hotel:inbound?p.inboundHotel:foreign?p.foreignHotel:'',
    alternatives:inbound?[p.inboundHotel]:p.outboundHotels,transfer:!inbound&&foreign&&Boolean(p.foreignHotel)};
}
export function mealPolicy(p,m,person) {
  const matched = p.mealPolicies.filter(r=>(r.nationality==='*'||key(r.nationality)===key(person.nationality) || thai(r.nationality)&&thai(person.nationality))
    && (r.direction==='*'||r.direction===m.direction) && (r.classification==='*'||r.classification===person.classification));
  const outbound=m.direction==='Outbound' && person.classification==='Crew';
  const requirement=matched.map(rule=>({rule,specificity:[rule.nationality,rule.direction,rule.classification].filter(v=>v!=='*').length}))
    .sort((a,b)=>b.specificity-a.specificity)[0]?.rule.required;
  return {required:requirement ?? (outbound && p.outboundMealAllowance),payer:p.mealsCompany,
    limit:outbound && thai(person.nationality)?p.thaiMealLimit:null,excludeAlcohol:outbound&&p.excludeAlcohol};
}

function ensureRotation(s,on,ctx) {
  const existing=s.rotations.find(row=>row.date===on);
  if (existing) return existing;
  const r={id:ctx.id(),date:on,phase:'Received',notes:'',createdAt:ctx.now};
  s.rotations.push(r);
  return r;
}

function addTask(s,definition,ctx) {
  const existing=s.tasks.find(t=>t.key===definition.key);
  if (existing) return existing;
  const task={id:ctx.id(),status:'Not Started',priority:'Normal',pic:'',externalContact:'',followUp:'',
    dependencies:[],remarks:'',completion:null,withdrawn:false,...definition};
  s.tasks.push(task);
  return task;
}
function syncBookingTask(state,task) {
  const type=task.bookingType || task.service;
  if (!type || task.withdrawn) return;
  const confirmed=state.bookings.some(booking=>(booking.movementId===task.movementId||booking.members?.includes(task.movementId)) && booking.type===type &&
    (task.bookingNumberRequired ? Boolean(booking.number) && booking.status!=='Cancelled' : ['Confirmed','Completed'].includes(booking.status)));
  if (confirmed && ['Not Started','In Progress','Waiting for External','Blocked'].includes(task.status)) {
    task.status='Confirmed';
    task.bookingConfirmed=true;
  } else if (!confirmed && task.bookingConfirmed && task.status==='Confirmed') {
    task.status='In Progress';
    task.bookingConfirmed=false;
  }
}
function generate(s,r,ctx) {
  const wanted=new Set();
  const make=(m,code,title,due,extra={})=>{
    const taskKey=r.id+':'+(m?.id || 'rotation')+':'+code;
    wanted.add(taskKey);
    const task=addTask(s,{key:taskKey,rotationId:r.id,movementId:m?.id || '',title,due,mandatory:true,preparation:true,generated:true,...extra},ctx);
    Object.assign(task,{title,mandatory:extra.mandatory ?? true,compliance:extra.compliance ?? false,evidence:extra.evidence || ''});
    if (extra.workflow) task.workflow=extra.workflow;
    if (extra.externalContact && !task.externalContact) task.externalContact=extra.externalContact;
    if (!task.customDue) task.due=due;
    task.withdrawn=false;
    return task;
  };
  const roster=make(null,'roster','Verify crew list against the rotation date',r.date);
  roster.workflow='Preparation';
  if (r.detailedWorkflow) {
    for (const [code,title,role] of preparationChecklist) {
      const task=make(null,'prep-'+code,title,r.date,{workflow:'Preparation',mandatory:false,externalContact:contactFor(s,role)});
      const value=r.intake?.[code==='owner'?'pic':code];
      if (value && ['inbound','outbound','owner'].includes(code) && !satisfied(task)) {
        task.status='Completed';task.completion=ctx.now;
        task.intakeConfirmed=true;
        if (code==='owner' && !task.pic) task.pic=value;
      } else if (!value && task.intakeConfirmed) {
        task.status='Not Started';task.completion=null;task.intakeConfirmed=false;
      }
    }
  }
  for (const m of s.movements.filter(m=>m.rotationId===r.id&&m.active)) {
    const person=one(s.people,m.personId,'Personnel');
    const p=s.policy;
    const needs=new Set(m.services);
    if(s.bookings.some(b=>b.type==='Medical'&&b.movementId===m.id&&b.details?.program&&b.status!=='Cancelled'))needs.add('Medical');
    const thaiInbound=person.classification==='Crew' && m.direction==='Inbound' && thai(person.nationality);
    if (person.classification==='Crew' && person.nationality && !thai(person.nationality)) {
      for (const type of p.foreignCrewDocuments) needs.add(type);
    }
    const meals=mealPolicy(p,m,person);
    if (meals.required) needs.add('Meals');
    for (const skip of m.exceptions.skipServices) needs.delete(skip);
    if(m.flightMode) needs.delete('Flight');
    if(m.direction!==p.hiDirection)needs.delete('Medical');
    if(m.noHotel && m.direction===p.hiDirection) needs.delete('Hotel');
    if (!person.nationality && p.verifyNationality) {
      make(m,'nationality','Verify nationality in the personnel profile',r.date,{nationalityReview:true,priority:'High',compliance:true});
    }
    if (person.classification==='Visitor' && p.visitorPermit) {
      make(m,'urgent-permit','Urgent Work Permit · FVSB internal workflow',r.date,{compliance:true,evidence:'Urgent Work Permit',priority:'High'});
    }
    const docTypes = needs.has('Visa') || needs.has('Work Permit') ? ['Visa','Work Permit'].filter(x=>needs.has(x)) : [];
    for (const type of docTypes) {
      const doc = s.documents.filter(d=>d.personId===person.id && d.kind===type && d.expiry).sort((a,b)=>b.expiry.localeCompare(a.expiry))[0];
      if (!doc || doc.expiry<=minusMonths(r.date,-p.renewalMonths)) {
        const unverified=!doc || doc.expiry<r.date;
        make(m,'renew-'+type.toLowerCase(),'Verify / renew '+type,doc ? minusMonths(doc.expiry,p.renewalMonths) : r.date,
          {compliance:unverified,evidence:type,mandatory:unverified,priority:unverified?'High':'Normal'});
      }
    }
    for (const type of needs) {
      if (type==='Visa' || type==='Work Permit') continue;
      let label='Arrange '+type;
      let due=r.date;
      let plan;
      if (type==='Flight') {
        plan=flightPlan(p,r.date,m,person);
        due=plan.confirmBy;
        label+=' · '+plan.travelDate+(plan.departureAfter?' after '+plan.departureAfter:'');
      }
      if (type==='Hotel') label += m.direction==='Inbound' && person.classification==='Crew'
        ? ' · '+p.inboundCompany+' / '+p.inboundHotel : ' · '+p.outboundCompany;
      if (type==='Meals') {
        label+=' · '+meals.payer;
        if (meals.limit!==null) label+=' · THB '+String(meals.limit/100);
        if (meals.excludeAlcohol) label+=' · exclude alcohol';
      }
      const role=type==='Hotel' && m.direction==='Outbound' ? '' :
        ({Flight:'flight',Hotel:'hotel',Transportation:'transfer',Training:'training'})[type];
      const contactId=contactFor(s,role);
      const workflow=type==='Meals'?'Hotel':type;
      const booking=make(m,'service-'+type.toLowerCase(),label,due,{service:type,workflow,externalContact:contactId});
      syncBookingTask(s,booking);
      if (r.detailedWorkflow && !(thaiInbound && ['Flight','Hotel','Transportation'].includes(type))) {
        let previous='';
        for (const [code,title] of serviceWorkflow[type] || []) {
          const stepDue=code==='send' && plan ? plan.ticketBy : code==='manifest' && plan ? plan.manifestBy : due;
          const dependencies=type==='Flight' && code==='ticket' ? [booking.id] :
            type==='Flight' && ['send','manifest'].includes(code) ? [previous] : [];
          previous=make(m,type.toLowerCase()+'-step-'+code,title,stepDue,
            {workflow,mandatory:false,dependencies:dependencies.filter(Boolean),externalContact:contactId,
              evidenceCategory:(type==='Flight' && ['request','ticket','manifest'].includes(code) || type==='Hotel' && code==='rooming')?'personal':''}).id;
        }
      }
      if (r.detailedWorkflow && type==='Hotel' && m.direction==='Inbound' && person.classification==='Crew') {
        const monthEnd=offset(minusMonths(r.date.slice(0,7)+'-01',-1),-1);
        make(m,'hotel-meal-summary','Send monthly meal details to GAC',offset(monthEnd,-6),
          {workflow:'Hotel',mandatory:false});
      }
      if (type==='Training') {
        if (p.trainingConsolidation) make(m,'training-cost','Consolidate training costs',r.date,{workflow:'Training',dependencies:[booking.id],externalContact:contactId});
        make(m,'training-ref','Obtain training reference from '+p.trainingReferenceContact,r.date,{workflow:'Training',dependencies:[booking.id],externalContact:contactId});
      }
    }
    if (r.detailedWorkflow && thaiInbound) {
      const plan=flightPlan(p,r.date,m,person);
      const assigned={Flight:contactFor(s,'flight'),Hotel:contactFor(s,'hotel'),Transportation:contactFor(s,'transfer')};
      const hotelContact=s.contacts.find(contact=>contact.id===assigned.Hotel)?.name || 'ผู้ประสานงาน '+p.inboundCompany;
      const documents=[];
      for (const [workflow,code,title] of thaiInboundCrewChecklist) {
        if (assigned[workflow]!==undefined && !needs.has(workflow)) continue;
        const label=workflow==='Hotel' && code==='request' ? 'ส่งข้อมูลให้ '+hotelContact+' จอง '+p.inboundHotel : title;
        const requiresAttachment=code==='ticket' || code==='manifest';
        const due=workflow==='Flight'?plan.confirmBy:r.date;
        const bookingType=code==='number'?'Flight':code==='room'?'Hotel':'';
        const task=make(m,'thai-inbound-'+workflow+'-'+code,label,due,{workflow,profileChecklist:'Inbound · Crew · Thai',requiresAttachment,
          evidenceCategory:requiresAttachment || code==='identity' || workflow==='Flight' && code==='request'?'personal':'',
          externalContact:assigned[workflow],bookingType,bookingNumberRequired:code==='number',
          dependencies:code==='send'?[...documents]:[]});
        if (requiresAttachment) documents.push(task.id);
        if(code==='send'){
          const ticket=s.tasks.find(t=>t.movementId===m.id&&t.key.endsWith(':thai-inbound-Flight-ticket'));
          if(ticket){
            if(m.flightMode)task.dependencies=task.dependencies.filter(id=>id!==ticket.id);
            else if(task.externalArrival&&documents.includes(ticket.id)&&!task.dependencies.includes(ticket.id))task.dependencies.push(ticket.id);
          }
          if(m.flightMode)task.externalArrival=true;
          else delete task.externalArrival;
        }
        if (bookingType) syncBookingTask(s,task);
      }
    }
  }
  for (const task of s.tasks) {
    if (task.rotationId===r.id && task.generated && !wanted.has(task.key) && task.id!==roster.id) task.withdrawn=true;
  }
}

// Compare the effective workbook after identity matching, partial merges and locked dates.
function changedCells(previous,months,planned,input){
  const changes={};
  if(!previous)return changes;
  const next=new Map(planned.map(row=>[row.personId,row.entries]));
  for(const month of months){
    const baseline=previous.archivedMonths?.[month] || (previous.months.includes(month)?previous:null);
    if(!baseline)continue;
    const old=new Map(baseline.people.map(row=>[row.personId,row.entries]));
    const prior=baseline.changes?.[month]||{};
    const delta={};
    for(const id of new Set([...old.keys(),...next.keys(),...Object.keys(prior)])){
      const before=old.get(id)||{},after=next.get(id)||{},changed={};
      for(const on of new Set([...Object.keys(before),...Object.keys(after),...Object.keys(prior[id]||{})])){
        if(!on.startsWith(month+'-'))continue;
        if(input.mode&&(on<input.from||on>input.to)){
          if(Object.hasOwn(prior[id]||{},on))changed[on]=prior[id][on];
        }else if(before[on]!==after[on])changed[on]=before[on]??null;
      }
      if(Object.keys(changed).length)delta[id]=changed;
    }
    if(Object.keys(delta).length)changes[month]=delta;
  }
  return changes;
}

function importSchedule(s,input,ctx) {
  const revision=date(input.revision,'schedule revision');
  if (s.schedule && revision<s.schedule.revision) fail('A newer schedule is already in use');
  const months=[...new Set(limitList(input.months,36,'workbook months'))].sort();
  if (!months.length || months.some(month=>!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))) fail('Invalid workbook months');
  const rows=limitList(input.people,150,'workbook personnel');
  if (!rows.length) fail('No personnel in the workbook');
  const seen=new Set(), imports=new Map(), planned=[];
  for (const row of rows) {
    const name=required(row?.name,'Crew name');
    const company=text(row.company), position=text(row.position);
    const identity=personKey(name,company);
    if (seen.has(identity)) fail('Duplicate name and company in the workbook. Resolve the duplicate before importing.');
    seen.add(identity);
    const matches=s.people.filter(p=>input.mode&&row.personId?p.id===row.personId:personKey(p.name,p.company)===identity);
    if (matches.length>1) fail('Multiple existing profiles match one workbook entry');
    let person=matches[0];
    if (!person) {
      person={id:ctx.id(),name,company,position,classification:'Crew',nationality:'',notes:''};
      s.people.push(person);
    }
    if (input.mode && row.position) person.position=position;
    if (!row.entries || typeof row.entries !== 'object' || Array.isArray(row.entries)) fail('Invalid workbook days');
    const cells=Object.entries(row.entries);
    if (cells.length>1120) fail('Too many workbook date cells');
    const entries={};
    for (const [on,code] of cells) {
      date(on,'workbook day');
      if (!months.includes(on.slice(0,7))) fail('Workbook day lies outside its month list');
      if (!codeSet.includes(code)) integer(code,1,1000,'day number');
      entries[on]=code;
      if (codeSet.includes(code)) {
        if (!imports.has(on)) imports.set(on,[]);
        imports.get(on).push({personId:person.id,direction:code==='HO'?s.policy.hoDirection:s.policy.hiDirection});
      }
    }
    const slot=row.slot == null ? null : integer(row.slot,1,1000,'roster number');
    planned.push({personId:person.id,name,company,position,slot,entries});
  }
  const touched=new Set();
  for (const [on,list] of imports) {
    const r=ensureRotation(s,on,ctx);
    if (r.partial || r.phase==='Closed' || ['Executed','Reconciliation'].includes(r.phase)) continue;
    touched.add(r.id);
    for (const row of list) {
      const match=s.movements.find(m=>m.rotationId===r.id && m.personId===row.personId && m.direction===row.direction);
      if (match) {
        if (!match.active && match.source==='excel'&&!match.replacement) match.active=true;
        continue;
      }
      s.movements.push({id:ctx.id(),rotationId:r.id,...row,source:'excel',active:true,services:['Flight','Hotel','Transportation'],exceptions:{skipServices:[]}});
    }
  }
  for (const m of s.movements.filter(m=>m.source==='excel')) {
    const r=one(s.rotations,m.rotationId,'Rotation');
    if (r.partial || ['Closed','Executed','Reconciliation'].includes(r.phase) || !months.includes(r.date.slice(0,7))) continue;
    const active=!m.replacement&&Boolean(imports.get(r.date)?.some(row=>row.personId===m.personId && row.direction===m.direction));
    if (m.active!==active) { m.active=active;touched.add(r.id); }
  }
  const archivedMonths={...s.schedule?.archivedMonths};
  for (const month of s.schedule?.months || []) {
    if (months.includes(month)) continue;
    archivedMonths[month]={revision:s.schedule.revision,source:s.schedule.source,changes:{[month]:s.schedule.changes?.[month]||{}},people:s.schedule.people.map(row=>({
      ...row,entries:Object.fromEntries(Object.entries(row.entries).filter(([on])=>on.startsWith(month+'-')))
    }))};
  }
  for (const month of months) delete archivedMonths[month];
  const changes=changedCells(s.schedule,months,planned,input);
  s.schedule={revision,source:required(input.source,'Workbook name'),months,people:planned,archivedMonths,changes};
  for (const id of touched) {
    const r=one(s.rotations,id,'Rotation');
    if(input.mode)r.detailedWorkflow=true;
    refreshRoster(s,r,ctx);
  }
  return {rotations:touched.size,personnel:planned.length};
}

// A manual correction is not a workbook upload. Preserve unrelated months,
// existing cell highlights and every other crew member's movement history.
function reviewExistingHO(s,moves,ctx){
  const touched=new Set();
  for(const {personId,from,to} of moves){
    const rotation=s.rotations.find(r=>r.date===from);
    const old=s.movements.find(m=>m.rotationId===rotation?.id&&m.personId===personId&&
      m.direction===s.policy.hoDirection&&m.source==='excel'&&m.active);
    if(!old)fail('ไม่พบ HO เดิมที่แก้ไขได้');
    old.active=false;
    touched.add(rotation);
    for(let d=from;d<to;d=new Date(Date.parse(d)+86400000).toISOString().slice(0,10)){
      const month=d.slice(0,7);
      const sc=s.schedule.archivedMonths?.[month]||s.schedule;
      const row=sc.people.find(p=>p.personId===personId);
      const value=row?.entries[d];
      if(d===from&&value!=='HO')fail('ตรวจ HO เดิมอีกครั้ง');
      if(d!==from&&typeof value!=='number')continue;
      const changes=(sc.changes??={})[month]??={};
      (changes[personId]??={})[d]=value;
      delete row.entries[d];
    }
  }
  for(const rotation of touched)refreshRoster(s,rotation,ctx);
  return {rotations:touched.size,personnel:new Set(moves.map(m=>m.personId)).size};
}

function validateExceptions(value={}) {
  const skipServices=limitList(value.skipServices || [],serviceTypes.length,'service exceptions')
    .map(service=>choice(service,serviceTypes,'service'));
  const travelDate=date(value.travelDate,'exception travel date',true);
  if (value.departureAfter && !clock(value.departureAfter)) fail('Invalid exception departure time');
  const reason=text(value.reason,1000);
  if ((skipServices.length || travelDate || value.departureAfter) && !reason) fail('Individual exceptions require a reason');
  return {skipServices:[...new Set(skipServices)],travelDate,departureAfter:value.departureAfter || '',reason};
}
const movementFor = (s,input,r) => {
  if (!input.movementId) return null;
  const m = one(s.movements,input.movementId,'Movement');
  if (m.rotationId!==r.id || !m.active) fail('Movement is not active in this rotation');
  return m;
};
const regen = (s,personId,ctx) => {
  for (const r of s.rotations) if (phases.indexOf(r.phase)<phases.indexOf('Executed')
    && (!personId || s.movements.some(m=>m.rotationId===r.id&&m.personId===personId&&m.active))) generate(s,r,ctx);
};
function refreshRoster(s,r,ctx) {
  const roster=s.tasks.find(t=>t.key===r.id+':rotation:roster');
  const signature=s.movements.filter(m=>m.rotationId===r.id&&m.active).map(m=>m.id).sort().join(',');
  if (roster && roster.rosterSignature!==signature) {
    roster.status='Not Started';
    roster.completion=null;
  }
  generate(s,r,ctx);
  s.tasks.find(t=>t.key===r.id+':rotation:roster').rosterSignature=signature;
}
function scheduleRenewal(s,service,year,month,dueDay,ctx,automatic=false) {
  const due=date(year+'-'+String(month).padStart(2,'0')+'-'+String(dueDay).padStart(2,'0'),'renewal due date');
  let row=s.recurring.find(item=>key(item.service)===key(service)&&item.year===year);
  if (!row) {
    row={id:ctx.id(),service,year,due,automatic};s.recurring.push(row);
  }
  if (!automatic) row.automatic=false;
  const task=addTask(s,{key:'recurring:'+row.id,title:'Renew '+service,rotationId:'',movementId:'',due,mandatory:false,preparation:false,
    externalContact:service==='TrueVisions'?contactFor(s,'television'):''},ctx);
  if (!satisfied(task) && !ended(task)) {
    row.due=due;
    if (!task.customDue) task.due=due;
  }
  task.withdrawn=false;
  if (service==='TrueVisions') {
    row.vesselId='bualuang';
    for (const [code,title] of trueVisionsWorkflow) {
      const target=code==='expiry'?offset(due,-1):code==='next'?minusMonths(due,-12):due;
      const detail=addTask(s,{key:'recurring:'+row.id+':'+code,title,rotationId:'',movementId:'',due:target,
        recurringId:row.id,mandatory:false,preparation:false,externalContact:contactFor(s,'television')},ctx);
      if (!detail.customDue && !satisfied(detail)) detail.due=target;
      detail.withdrawn=false;
    }
  }
  return {row,task};
}
export function syncDocumentRenewals(s,ctx) {
  const latest=new Map();
  for (const doc of s.documents.filter(d=>d.personId && d.expiry && isPermit(d.kind))) {
    const group=doc.personId+':'+doc.kind;
    if (!latest.has(group) || latest.get(group).expiry<=doc.expiry) latest.set(group,doc);
  }
  const current=new Set();
  for(const doc of s.documents.filter(d=>d.personId&&d.expiry&&d.kind==='Medical')){
    const key=(doc.kor5?'kor5:':'medical:')+doc.personId;
    if(!latest.has(key)||latest.get(key).expiry<=doc.expiry)latest.set(key,doc);
  }
  for (const doc of latest.values()) {
    if(doc.kind==='Medical'){
      for(const days of s.policy.medicalAlerts||[90,60,30]){
        const due=offset(doc.expiry,-days);
        const t=addTask(s,{key:'expiry:'+doc.id+':'+days,title:(doc.kor5?'คร.5 · ':'Medical report · ')+days+' days',personId:doc.personId,documentKind:'Medical',rotationId:'',movementId:'',due,mandatory:false,preparation:false},ctx);
        current.add(t.id);t.withdrawn=false;
      }
      continue;
    }
    const task=addTask(s,{key:'expiry:'+doc.id,title:'Renew '+doc.kind,personId:doc.personId,documentKind:doc.kind,rotationId:'',movementId:'',
      due:minusMonths(doc.expiry,s.policy.renewalMonths),mandatory:false,preparation:false},ctx);
    if (!task.customDue) task.due=minusMonths(doc.expiry,s.policy.renewalMonths);
    current.add(task.id);
    task.withdrawn=false;
  }
  for (const task of s.tasks) if (task.key.startsWith('expiry:') && !current.has(task.id)) task.withdrawn=true;
}
export const customChecklist = (state,rotationId) => state.tasks.filter(task=>
  task.rotationId===rotationId && task.customChecklist && !task.withdrawn);

function editChecklist(s,r,input,ctx) {
  const existing=customChecklist(s,r.id);
  const byId=new Map(existing.map(task=>[task.id,task]));
  const kept=new Set();
  for (const entry of limitList(input.entries,40,'checklist entries')) {
    const title=required(entry?.title,'Checklist title',120);
    if (entry.id) {
      const task=byId.get(entry.id);
      if (!task || kept.has(task.id)) fail('Checklist entry must belong to this rotation');
      kept.add(task.id);
      task.title=title;
    } else {
      addTask(s,{key:'custom-checklist:'+ctx.id(),rotationId:r.id,movementId:'',title,due:'',
        customChecklist:true,mandatory:false,preparation:false,compliance:false,generated:false},ctx);
    }
  }
  for (const task of existing) {
    if (kept.has(task.id)) continue;
    if (s.tasks.some(item=>item.rotationId===r.id && !item.withdrawn && item.dependencies.includes(task.id))) {
      fail('Remove this entry from task dependencies before removing it from the checklist');
    }
    task.withdrawn=true;
    task.status='Cancelled';
    task.completion=null;
  }
}
const approvalSignature=b=>JSON.stringify([b.cost,b.currency,b.vendor,b.date,b.members,b.travellers?.map(t=>[t.movementId,t.option,t.fare]),Object.entries(b.details||{}).sort(([a],[b])=>a.localeCompare(b))]);
function bookingDetails(s,type,input,old,movement) {
  const data=input.details ?? old?.details ?? {};
  if(type==='Medical'){
    if(input.status==='Cancelled')return old?.details||{};
    if(!movement||movement.direction!==s.policy.hiDirection)fail('นัดตรวจสุขภาพได้เฉพาะ HI');
    if(old&&old.movementId!==movement.id)fail('Medical appointment belongs to another passenger');
    return {program:choice(data.program,programs,'Medical program'),kor5:choice(data.kor5,['yes','no'],'คร 5')};
  }
  if (type==='Flight') {
    const arrivalTime=text(data.arrivalTime);
    if (arrivalTime && !clock(arrivalTime)) fail('Invalid flight arrival time');
    return {airline:text(data.airline,100),travelCue:text(data.travelCue),pnr:text(data.pnr),options:text(data.options,2000),flightNo:text(data.flightNo,20),origin:text(data.origin,80),destination:text(data.destination,80),arrivalTime};
  }
  if (type==='Hotel') {
    const checkIn=date(data.checkIn,'check-in',true);
    const checkOut=date(data.checkOut,'check-out',true);
    const dayUse=data.dayUse===true;
    if(dayUse&&(!checkIn||checkIn!==checkOut||!clock(data.inTime)||!clock(data.outTime)||data.inTime>=data.outTime))fail('Check day use dates and times');
    if (!dayUse && checkIn && checkOut && checkOut<=checkIn) fail('Check-out must be after check-in');
    for(const k of ['departureTime','shuttleTime','inTime','outTime'])if(data[k]&&!clock(data[k]))fail('Check hotel or transfer time');
    const bookingType=choice(data.bookingType??old?.details?.bookingType??s.financial.find(f=>old&&f.bookingId===old.id)?.bookingType??'Crew change',invoiceBookingTypes,'booking type');
    return {bookingType,purpose:text(data.purpose),departureFlight:text(data.departureFlight,22),departureTime:text(data.departureTime),shuttleTime:text(data.shuttleTime),checkIn,checkOut,dayUse,inTime:text(data.inTime),outTime:text(data.outTime),meal:text(data.meal),room:text(data.room),payer:text(data.payer),transfer:data.transfer===true};
  }
  if (type==='Training') {
    const certificateId=text(data.certificateId);
    if (certificateId) {
      const certificate=one(s.documents,certificateId,'Training certificate');
      if (certificate.kind!=='Training' || !movement || certificate.personId!==movement.personId) fail('Choose a certificate for the booked personnel');
    }
    return {transportCost:integer(data.transportCost??0,0,1e12,'transport cost'),course:text(data.course),hotelCost:integer(data.hotelCost ?? 0,0,1e12,'training hotel cost'),
      flightCost:integer(data.flightCost ?? 0,0,1e12,'training flight cost'),certificateId};
  }
  if (type==='Transportation') return {...(data.provider?{provider:choice(data.provider,['GAC','Sub'],'transport provider')}:{}),driver:text(data.driver),vehicle:text(data.vehicle),seats:integer(data.seats??1,1,150,'seats'),pickup:text(data.pickup),destination:text(data.destination)};
  return {};
}
function saveChecklistTask(s,input,ctx){
  let id='';
  const task=input.id ? one(s.tasks,input.id,'Task') : null;
  const r=(task?.rotationId || input.rotationId) ? writableRotation(s,task?.rotationId || input.rotationId) : null;
  const dependencies=[...new Set(limitList(input.dependencies || [],50,'dependencies'))];
  const reaches=(at,seen=new Set())=>{
    if (at===task?.id) return true;
    if (seen.has(at)) return false;
    seen.add(at);
    return one(s.tasks,at,'Dependency').dependencies.some(next=>reaches(next,seen));
  };
  for (const dep of dependencies) {
    const other=one(s.tasks,dep,'Dependency');
    if (other.rotationId!==(r?.id || '') || (other.emergencyId || '')!==(task?.emergencyId || '') || reaches(dep)) fail('Dependencies must be in the same round and acyclic');
  }
  if (input.externalContact) one(s.contacts,input.externalContact,'Contact');
  const status=choice(input.status,statuses,'task status');
  if (task?.withdrawn) fail('The task is no longer applicable to the active roster');
  if (task?.nationalityReview && ['Confirmed','Completed'].includes(status)) fail('Set the nationality in the personnel profile');
  if (task?.requiresAttachment && ['Confirmed','Completed'].includes(status) && !attached(s,task)) fail('Attach the required document before completing this task');
  if ((task?.compliance || task?.requiresAttachment || (!task && input.compliance===true)) && ended({status})) fail('Mandatory compliance or evidence cannot be cancelled or marked not applicable');
  if ((task?.compliance || (!task && input.compliance===true)) && status==='Completed' &&
    (!task || !complianceEvidence(s,task,r?.date || ''))) fail('Record valid compliance evidence before completing this task');
  if (['Confirmed','Completed'].includes(status) && dependencies.some(dep=>!satisfied(one(s.tasks,dep,'Dependency'))))
    fail('Complete dependencies before confirming this task');
  const row={pic:text(input.pic),due:date(input.due,'task due',true),followUp:date(input.followUp,'follow-up',true),
    status,priority:choice(input.priority,['Low','Normal','High','Urgent'],'priority'),dependencies,
    externalContact:text(input.externalContact),remarks:text(input.remarks,1600),
    completion:status==='Completed'?(task?.completion || ctx.now):null};
  if (task) Object.assign(task,row,{customDue:task.customDue || row.due!==task.due,bookingConfirmed:task.bookingConfirmed && row.status==='Confirmed'}); else {
    const m=r ? movementFor(s,input,r) : null;
    const serviceCheck=input.serviceCheck?choice(input.serviceCheck,['HotelMail','Hotel','Transportation'],'service check'):'';
    if(serviceCheck&&(!m||s.tasks.some(t=>t.movementId===m.id&&t.serviceCheck===serviceCheck&&!t.withdrawn&&!ended(t))))fail('Check service task');
    id=ctx.id();
    s.tasks.push({id,...(serviceCheck?{serviceCheck}:{}),key:'manual:'+id,rotationId:r?.id || '',movementId:m?.id || '',title:required(input.title,'Task title'),
      mandatory:input.mandatory===true || input.compliance===true,preparation:Boolean(r),compliance:input.compliance===true,withdrawn:false,generated:false,...row});
  }
  return task?.id || id;
}

// Retire only legacy duplicate-HO checks. Keep task history and normal import reviews.
export function retireHOChecks(state) {
  if (!state.revisions?.some(r=>r.hoMoves?.length)) return state;
  const tasks=state.tasks.map(t=>{
    if(t.withdrawn||t.compliance||!t.movementId||!t.key?.startsWith('review:'))return t;
    const [,revision,oldId]=t.key.split(':');
    const rev=state.revisions[Number(revision)-1];
    if(!rev?.hoMoves?.length||!rev.removed?.includes(oldId))return t;
    const old=state.movements.find(m=>m.id===oldId);
    const from=state.rotations.find(r=>r.id===old?.rotationId)?.date;
    if(!old||!rev.hoMoves.some(m=>m.personId===old.personId&&m.from===from))return t;
    return {...t,withdrawn:true};
  });
  return {...state,tasks};
}

export function applyFvsb(state,command,ctx) {
  const s=retireHOChecks(structuredClone(state || emptyFvsb()));
  s.policy={...defaults(),...s.policy};
  s.emergencies ??= [];
  const input=command.input || {};
  let id='', result={};
  switch(command.action) {
    case 'import': {
      if((ctx.enforceReview||input.mode) && (!input.mode||input.confirmed!==true)) fail('Confirm import first');
      const merged=input.mode?mergeRoster(s,input,fail):input;
      const moves=input.mode?resolveHO(s,merged,ctx.now,fail):[];
      result=input.mode&&input.hoReview?reviewExistingHO(s,moves,ctx):importSchedule(s,merged,ctx);
      if(input.mode){
        const diff=rosterDiff(state,s);
        const dates=new Map(s.rotations.map(r=>[r.id,r.date]));
        const targets=new Set();
        for(const move of moves){
          if(!move.personId)continue;
          const match=m=>m.personId===move.personId&&m.direction===s.policy.hoDirection;
          const old=diff.removed.find(m=>match(m)&&dates.get(m.rotationId)===move.from);
          const next=s.movements.find(m=>match(m)&&m.active&&dates.get(m.rotationId)===move.to);
          if(!next)fail('ไม่พบ HO ปลายทาง');
          if(old)targets.add(old.id);
        }
        (s.revisions??=[]).push({at:ctx.now,actor:ctx.actor,mode:input.mode,source:s.schedule.source,from:input.from,to:input.to,
          ...(moves.length?{hoMoves:moves,hoReview:!!input.hoReview}:{}),
          added:diff.added.map(m=>m.id),removed:diff.removed.map(m=>m.id),affected:diff.affected.map(b=>b.id)});
        for(const old of diff.removed){
          if(targets.has(old.id))continue;
          const replacement=diff.added.find(m=>m.personId===old.personId&&m.direction===old.direction);
          const target=replacement||old;
          const r=one(s.rotations,target.rotationId,'Rotation');
          for(const type of ['Flight','Hotel','Transportation','Additional costs','Manifest','Email']){
            addTask(s,{key:'review:'+s.revisions.length+':'+old.id+':'+type,rotationId:r.id,movementId:replacement?.id||'',
              title:'Review '+type+' · '+one(s.people,old.personId,'Crew').name+' · '+(replacement?'Rescheduled':'Withdrawn'),
              due:r.date,mandatory:!!replacement,preparation:true,priority:'High'},ctx);
          }
        }
      }
      break;
    }
    case 'policy': s.policy=validatePolicy(input);regen(s,null,ctx);break;
    case 'person': {
      const current=input.id ? one(s.people,input.id,'Personnel') : null;
      const row={id:current?.id || ctx.id(),name:required(input.name,'Name'),company:text(input.company),
        position:text(input.position),classification:choice(input.classification,personnelTypes,'personnel classification'),
        nationality:text(input.nationality),notes:text(input.notes,1000),
        ...Object.fromEntries(['airport','airline','hotel','pickup','phone','email','preferences'].map(k=>[k,text(input[k]??current?.[k])]))};
      if(row.email&&!/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(row.email))fail('Invalid crew email');
      const delay=input.offsignDelay===undefined?current?.offsignDelay:input.offsignDelay;
      if (delay!==null && delay!==undefined) {
        row.offsignDelay=integer(delay,0,14,'individual off-signer travel delay');
        row.offsignReason=required(input.offsignReason ?? current?.offsignReason,'Individual exception reason',500);
      } else {
        row.offsignDelay=null;
        row.offsignReason='';
      }
      if (s.people.some(p=>p.id!==row.id&&personKey(p.name,p.company)===personKey(row.name,row.company))) fail('A personnel profile with this name and company already exists');
      if (current) Object.assign(current,row); else s.people.push(row);
      id=row.id;regen(s,id,ctx);break;
    }
    case 'rotation': {
      const on=date(input.date,'rotation date');
      const r=ensureRotation(s,on,ctx);
      if (immutable(r)) fail('The rotation has already executed');
      r.notes=text(input.notes,1000);id=r.id;refreshRoster(s,r,ctx);break;
    }
    case 'heli': {
      const r=writableRotation(s,input.rotationId);
      if(immutable(r))fail('Executed rotation');
      const flights=r.flights??=[];
      const old=input.id?one(flights,input.id,'Helicopter'):null;
      if(old?.executed)fail('Flight already executed');
      const {checkIn,departure,arrival}=input;
      if(![checkIn,departure,arrival].every(clock)||checkIn>departure||departure>=arrival)fail('Check flight times');
      const code=required(input.code,'Flight code');
      if(flights.some(f=>f!==old&&f.code===code))fail('Duplicate flight');
      const list=[...new Set(limitList(input.passengers||[],150,'passengers'))];
      const row={id:old?.id||ctx.id(),code,checkIn,departure,arrival,manifest:text(input.manifest)};
      for(const mid of list){
        const m=movementFor(s,{movementId:mid},r);
        if(!m||m.executed)fail('Passenger already travelled');
        if(['Standby','No-show'].includes(m.outcome))fail('Change status to Scheduled before assigning');
        m.flightId=row.id;
      }
      for(const m of s.movements)if(m.flightId===row.id&&!list.includes(m.id))m.flightId='';
      if(old)Object.assign(old,row);else flights.push(row);
      id=r.id;break;
    }
    case 'fly': {
      const r=writableRotation(s,input.rotationId),flight=one(r.flights||[],input.id,'Flight');
      if(!['Services','Ready'].includes(r.phase)||flight.executed)fail('Start Services first or check flight status');
      const passengers=s.movements.filter(m=>m.rotationId===r.id&&m.active&&m.flightId===flight.id);
      if(!passengers.length||passengers.some(m=>['No-show','Standby'].includes(m.outcome)))fail('Check passenger list');
      const pending=new Set(readiness(s,r.id).pending);
      if(s.tasks.some(t=>pending.has(t.id)&&(!t.movementId||passengers.some(m=>m.id===t.movementId))))fail('Mandatory preparation or compliance remains unresolved');
      flight.executed=ctx.now;
      for(const m of passengers)m.executed=ctx.now;
      r.partial=s.movements.some(m=>m.active&&m.rotationId===r.id&&!m.executed);
      r.phase=r.partial?'Services':'Executed';
      id=r.id;break;
    }
    case 'outcome': {
      const r=writableRotation(s,input.rotationId),m=movementFor(s,input,r);
      if(!m||m.executed||immutable(r))fail('Cannot change this passenger');
      const outcome=choice(input.outcome,['No-show','Standby','Rescheduled','Scheduled'],'outcome');
      (m.history??=[]).push({outcome,actor:ctx.actor,at:ctx.now,flightId:m.flightId});
      m.outcome=outcome;
      if(outcome!=='Scheduled')m.flightId='';
      if(outcome==='Rescheduled'){
        const target=ensureRotation(s,date(input.date,'New rotation'),ctx);
        if(target.date<=r.date||target.partial||immutable(target)||s.movements.some(x=>x.rotationId===target.id&&x.personId===m.personId&&x.direction===m.direction))fail('Choose a later available rotation');
        m.active=false;
        const moved={id:ctx.id(),rotationId:target.id,personId:m.personId,direction:m.direction,active:true,source:'manual',services:m.services.slice(),exceptions:{skipServices:[]},previous:m.id};
        m.replacement=moved.id;
        s.movements.push(moved);
        target.detailedWorkflow=true;
        refreshRoster(s,target,ctx);refreshRoster(s,r,ctx);
        if(r.partial&&!s.movements.some(x=>x.rotationId===r.id&&x.active&&!x.executed)){
          r.partial=false;r.phase='Executed';
        }
        for(const type of ['Flight','Hotel','Transportation','Additional costs','Manifest','Email'])addTask(s,{key:'move:'+m.id+':'+type,movementId:moved.id,rotationId:target.id,
          title:'Review '+type+' after reschedule',due:target.date,mandatory:true,preparation:true},ctx);
      }
      id=r.id;break;
    }
    case 'review': {
      const r=writableRotation(s,input.rotationId);
      if(r.phase!=='Reconciliation')fail('Start reconciliation first');
      r.review={by:ctx.actor,at:ctx.now,zero:input.zero===true};
      id=r.id;break;
    }
    case 'reopen': {
      const r=one(s.rotations,input.rotationId,'Rotation');
      if(r.phase!=='Closed')fail('Only closed rotations can reopen');
      (r.reopenHistory??=[]).push({actor:ctx.actor,at:ctx.now,reason:required(input.reason,'Reason')});
      r.phase='Reconciliation';delete r.review;id=r.id;break;
    }
    case 'intake': {
      const r=writableRotation(s,input.rotationId);
      if (immutable(r)) fail('The rotation has already executed');
      r.intake={inbound:date(input.inbound,'inbound list received',true),outbound:date(input.outbound,'outbound list received',true),pic:text(input.pic)};
      r.detailedWorkflow=true;
      generate(s,r,ctx);id=r.id;break;
    }
    case 'flow': {
      const r=writableRotation(s,input.rotationId);
      const index=integer(input.step,0,rotationFlow.length-1,'flow step');
      const flow={...r.flowSteps,[index]:{title:required(input.title,'Step title',95),note:text(input.note,190)}};
      r.flowSteps=flow;
      id=r.id;break;
    }
    case 'hotel-profiles': {
      const actor=required(ctx.actor,'Profile owner');
      const profiles={};
      for(const key of Object.keys(hotelLabels)){
        const source=input.profiles?.[key];
        if(!source)fail('Missing hotel profile');
        try{
          profiles[key]={to:mailRecipientAddresses(source.to).join('; '),cc:mailRecipientAddresses(source.cc||'').join('; ')};
        }catch{fail('Check hotel addresses');}
        if(!profiles[key].to)fail('Missing hotel address');
        for(const field of ['coordinator','meal','payer','booker'])profiles[key][field]=text(source[field]);
      }
      profiles.billing=Object.fromEntries(['company','address','tax','delivery'].map(k=>[k,required(input.profiles?.billing?.[k],k,800)]));
      const list=s.hotelProfiles??=[];
      const old=list.find(p=>p.actor===actor);
      id=old?.id||ctx.id();
      const record={actor,id,profiles,updatedAt:ctx.now};
      if(old)Object.assign(old,record);else list.push(record);
      break;
    }
    case 'mail-template':
    case 'email-draft': {
      const r=one(s.rotations,input.rotationId,'Rotation');
      const m=movementFor(s,input,r);
      const step=integer(input.step,0,rotationFlow.length-1,'flow step');
      const template=choice(input.template,emailTemplatesByStep[step],'email template');
      if(isCrewManifest(template)&&(!m||m.direction!==manifestDirection(s.policy,template)||input.bookingId))fail('Choose an active movement matching the manifest');
      if (emailTemplates[template].direction && m?.direction!==emailTemplates[template].direction) fail('Select personnel matching the email template');
      const booking=input.bookingId ? one(s.bookings,input.bookingId,'Flight booking') : null;
      if(template==='medical'&&(!m||m.direction!==s.policy.hiDirection||booking?.status==='Cancelled'))fail('Select an active HI medical appointment');
      if (booking && (booking.type!==(template==='medical'?'Medical':isHotel(template)?'Hotel':'Flight') || booking.rotationId!==r.id || (booking.movementId!==(m?.id || '')&&!booking.members?.includes(m?.id)))) fail('Select a flight or hotel belonging to the email recipient and rotation');
      const actor=required(ctx.actor,'Draft author');
      const movementId=m?.id || '';
      s.emailDrafts ??= [];
      const monthly=template==='hotel-kantary'||(template==='hotel'&&input.hotelMonth!=null);
      const hotelMonth=monthly?(input.hotelMonth??r.date.slice(0,7)):'';
      if(monthly&&(typeof hotelMonth!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(hotelMonth)||
        hotelMonth!==r.date.slice(0,7)&&!s.schedule?.months?.includes(hotelMonth)&&!s.schedule?.archivedMonths?.[hotelMonth]))fail('Invalid hotel month');
      const existing=s.emailDrafts.find(d=>(!hotelMonth||(d.hotelMonth||r.date.slice(0,7))===hotelMonth)&&d.rotationId===r.id && d.step===step && d.template===template && d.movementId===movementId && (d.bookingId||'')===(booking?.id||'') && d.actor===actor);
      const subject=required(input.subject,'Subject',200);
      if (/[\r\n]/.test(subject)) fail('Use one line for Subject');
      const recipients=value=>{
        try {return mailRecipientAddresses(value ?? '').join('; ');}
        catch(error) {fail(error.message);}
      };
      const row={id:existing?.id || ctx.id(),rotationId:r.id,movementId,bookingId:booking?.id || '',bookingVersion:booking?.version||0,step,template,actor,to:recipients(input.to),cc:recipients(input.cc),bcc:recipients(input.bcc),
        mailStatus:input.sent===true?'Sent':choice(input.mailStatus||'Draft',['Draft','Waiting for Reply','Confirmed'],'email status'),
        followUp:date(input.followUp,'follow up',true),subject,body:required(input.body,'Email body',12000),updatedAt:ctx.now};
      if(hotelMonth)row.hotelMonth=hotelMonth;
      if(template==='flight-request'&&command.action==='email-draft'){
        const choices=quoteChoices(s,r.id,movementId);
        row.quoteRows=limitList(input.quoteRows??[],150,'flight selections').map(v=>{
          const match=choices.find(x=>x.movementId===v?.movementId&&x.bookingId===v.bookingId);
          if(!match||v.version!==match.version)fail('ตรวจสอบผู้โดยสารและเที่ยวบินในรอบนี้อีกครั้ง');
          return {movementId:match.movementId,bookingId:match.bookingId,option:text(v.option,2000),version:match.version};
        });
      }
      if(command.action==='mail-template'){
        const list=s.mailTemplates??=[];
        const previous=list.find(t=>t.actor===actor&&t.template===template);
        const saved={id:previous?.id||ctx.id(),template,actor,to:row.to,cc:row.cc,bcc:row.bcc,subject,body:row.body,updatedAt:ctx.now};
        if(isCrewManifest(template))Object.assign(saved,joiningTemplate(r.date,one(s.people,m.personId,'Crew'),row));
        if(previous)Object.assign(previous,saved);else list.push(saved);
        id=saved.id;break;
      }
      if(existing){
        (s.mailHistory??=[]).push({...existing});
        Object.assign(existing,row);
      }else s.emailDrafts.push(row);
      if(input.sent===true){
        if(!row.to)fail('Recipient required');
        const seq=plannerNumbers(s).get(r.id);
        if(seq&&!r.publishedNumber){
          if(s.rotations.some(x=>x.date.slice(0,4)===r.date.slice(0,4)&&x.publishedNumber===seq.number))fail('Crew change number conflict');
          r.publishedNumber=seq.number;
        }
        (s.mailHistory??=[]).push({...row,sentAt:ctx.now});
      }
      id=r.id;break;
    }
    case 'checklist': {
      const r=writableRotation(s,input.rotationId);
      editChecklist(s,r,input,ctx);
      id=r.id;break;
    }
    case 'flight-options': {
      const r=writableRotation(s,input.rotationId),m=movementFor(s,input,r);
      if(!m||immutable(r)||m.executed||m.flightMode)fail('Flight selection is not available');
      const seen=new Set();
      m.flightOptions=limitList(input.options,40,'flight options').map(item=>{
        const on=date(item?.date,'flight date');
        if(typeof item?.line!=='string'||item.line.length>50||typeof item.selected!=='boolean')fail('Invalid flight option');
        const [parsed]=flightOptionsFromText(item.line,on);
        if(!parsed||parsed.line!==item.line||seen.has(on+item.line))fail('Invalid or duplicate flight');
        seen.add(on+item.line);
        return {...parsed,selected:item.selected};
      });
      m.flightOptionVersion=(m.flightOptionVersion||0)+1;
      id=m.id;break;
    }
    case 'movement': {
      const r=writableRotation(s,input.rotationId);
      if (['Executed','Reconciliation'].includes(r.phase)) fail('Movement changes are closed after execution');
      const person=one(s.people,input.personId,'Personnel');
      const direction=choice(input.direction,movementTypes,'movement direction');
      const current=input.id ? one(s.movements,input.id,'Movement') : null;
      if(current?.replacement)fail('Already rescheduled');
      if(current?.executed)fail('Passenger already travelled');
      if (current && (current.rotationId!==r.id || current.personId!==person.id || current.direction!==direction)) fail('Movement identity cannot change');
      if (!current && s.movements.some(m=>m.rotationId===r.id&&m.personId===person.id&&m.direction===direction)) fail('Movement already exists');
      const row={id:current?.id || ctx.id(),rotationId:r.id,personId:person.id,direction,source:current?.source || 'manual',
        active:input.active!==false,services:[...new Set(limitList(input.services || [],serviceTypes.length,'required services').map(v=>choice(v,serviceTypes,'service')))],
        exceptions:validateExceptions(input.exceptions)};
      if (current) Object.assign(current,row);else s.movements.push(row);
      if(input.noHotel!==undefined){
        if(direction!==s.policy.hiDirection||typeof input.noHotel!=='boolean')fail('No hotel is available only for HI');
        if(input.noHotel)(current||row).noHotel=true;
        else delete (current||row).noHotel;
      }
      if(input.flightMode!==undefined){
        const modes=direction===s.policy.hiDirection?['home','none']:['DMK','BKK','hotel','agent','none'];
        if(input.flightMode==='')delete (current||row).flightMode;
        else (current||row).flightMode=choice(input.flightMode,modes,'travel arrangement');
        if(input.flightMode!=='agent')delete (current||row).agentMeeting;
      }
      if(input.agentMeeting!==undefined){
        const target=current||row;
        if(direction!==s.policy.hoDirection||target.flightMode!=='agent')fail('Meeting point requires an inbound agent flight');
        if(input.agentMeeting==='')delete target.agentMeeting;
        else target.agentMeeting=choice(input.agentMeeting,['BKK','DMK','hotel'],'agent meeting point');
      }
      if(input.agentFlight!==undefined){
        if((current||row).flightMode!=='agent'||typeof input.agentFlight!=='string'||input.agentFlight.length>1000)fail('Invalid agent flight details');
        (current||row).agentFlight=input.agentFlight.trim();
      }
      id=row.id;refreshRoster(s,r,ctx);break;
    }
    case 'generate': {
      const r=writableRotation(s,input.rotationId);
      if (immutable(r)) fail('The rotation has already executed');
      r.detailedWorkflow=true;id=r.id;generate(s,r,ctx);break;
    }
    case 'task':
      id=saveChecklistTask(s,input,ctx);
      break;
    case 'checklist-save': {
      const changes=limitList(input.changes,32,'checklist changes');
      if(!changes.length)fail('Empty checklist');
      const seen=new Set();
      for(const change of changes){
        if(!change||typeof change!=='object')fail('Invalid checklist change');
        const status=choice(change.status,['Completed','Not Started'],'checklist status');
        const task=change.id?one(s.tasks,change.id,'Task'):null;
        if(task){
          if(seen.has(task.id)||ended(task))fail('Invalid checklist task');
          seen.add(task.id);
          id=saveChecklistTask(s,{...task,status},ctx);
        }else{
          const serviceCheck=choice(change.serviceCheck,['HotelMail','Hotel','Transportation'],'service check');
          id=saveChecklistTask(s,{rotationId:change.rotationId,movementId:change.movementId,serviceCheck,
            title:change.title,status,priority:'Normal',pic:ctx.actor},ctx);
        }
      }
      break;
    }
    case 'phase': {
      const r=writableRotation(s,input.rotationId);
      const next=choice(input.phase,phases,'rotation phase');
      if (phases.indexOf(next)!==phases.indexOf(r.phase)+1) fail('Move to the next workflow stage');
      if (['Ready','Executed'].includes(next) && !readiness(s,r.id).ready) fail('Mandatory preparation or compliance remains unresolved');
      if(next==='Executed' && (r.flights?.length||s.movements.some(m=>m.rotationId===r.id&&m.active&&['Standby','No-show'].includes(m.outcome))))fail('Execute each helicopter flight separately');
      if (next==='Closed') {
        if(ctx.enforceReview&&!r.review)fail('PIC must submit for review');
        const ledger=s.financial.filter(f=>f.rotationId===r.id);
        const zero=r.review?.zero&&!s.bookings.some(b=>b.rotationId===r.id&&b.cost>0&&b.status!=='Cancelled')&&!ledger.length;
        if ((!ledger.length&&!zero) || ledger.some(f=>f.status!=='Reconciled') ||
          s.bookings.some(b=>b.rotationId===r.id && b.status!=='Cancelled' && b.cost>0 && !ledger.some(f=>f.bookingId===b.id)))
          fail('Reconcile the rotation and each chargeable booking before closing');
      }
      r.phase=next;
      if (next==='Planned' && !r.detailedWorkflow) {r.detailedWorkflow=true;generate(s,r,ctx);}
      id=r.id;break;
    }
    case 'limits': {
      const type=choice(input.type,serviceTypes,'service');
      const currency=choice(input.currency,['THB','USD','SGD','EUR','GBP'],'currency');
      (s.limits??={})[type+':'+currency]=integer(input.amount,0,1e12,'limit');
      break;
    }
    case 'approve': {
      const b=one(s.bookings,input.id,'Booking');
      writableRotation(s,b.rotationId);
      b.approval={by:ctx.actor,at:ctx.now,signature:approvalSignature(b)};
      id=b.id;break;
    }
    case 'booking': {
      const r=writableRotation(s,input.rotationId);
      const existing=input.id ? one(s.bookings,input.id,'Booking') : null;
      const cancelling=!!existing&&input.status==='Cancelled';
      const m=cancelling?s.movements.find(m=>m.id===existing.movementId):movementFor(s,input,r);
      const type=choice(input.type,serviceTypes,'booking type');
      if (existing && (existing.rotationId!==r.id || existing.type!==type)) fail('Booking type and round are fixed');
      const serviceDate=date(input.date,'booking date');
      const status=choice(input.status,['Planned','Requested','Confirmed','Completed','Cancelled'],'booking status');
      const reference=text(input.reference);
      const cost=integer(input.cost ?? 0,0,1e12,'booking amount in minor units');
      if (type==='Training' && ['Confirmed','Completed'].includes(status) &&
        (!reference || (s.policy.trainingConsolidation && !input.consolidated))) fail('Training requires cost consolidation and the reference from '+s.policy.trainingReferenceContact);
      if(existing?.status==='Cancelled'&&status!=='Cancelled')fail('Create a new booking for cancelled service');
      if (input.contactId) one(s.contacts,input.contactId,'Contact');
      let number=existing?.number || '';
      if (type==='Flight' && !number) {
        const issued=ctx.enforceReview?new Date(Date.parse(ctx.now)+7*3600000).toISOString():serviceDate;
        const year=Number(issued.slice(0,4))-(Number(issued.slice(5,7))<s.policy.flightResetMonth?1:0);
        const next=(s.flightCounters[year] || 0)+1;
        s.flightCounters[year]=next;number=(ctx.enforceReview?'FVSB-':'')+year+'-'+String(next).padStart(4,'0');
      }
      const row={id:existing?.id || ctx.id(),rotationId:r.id,movementId:m?.id || '',type,number,date:serviceDate,
        time:input.time || '',vendor:text(input.vendor),reference,contactId:text(input.contactId),
        status,cost,currency:choice(input.currency || 'THB',['THB','USD','SGD','EUR','GBP'],'currency'),
        consolidated:input.consolidated===true,remarks:text(input.remarks,1200),details:bookingDetails(s,type,input,existing,m)};
      if (row.time && !clock(row.time)) fail('Invalid booking time');
      const others=cancelling?(existing.members||[]).filter(id=>id!==existing.movementId):limitList(input.members||[],150,'members');
      row.members=[...new Set([row.movementId,...others].filter(Boolean))];
      if(others.length&&!m)fail('Select a primary passenger');
      if(others.length&&!['Flight','Hotel','Transportation'].includes(type))fail('Only flight, hotel or transfer groups');
      if(!cancelling)for(const movementId of row.members)movementFor(s,{movementId},r);
      row.split=choice(input.split||'Equal',['Shared','Custom','Equal'],'split');
      try {row.shares=allocate(cost,row.members,row.split,input.custom);}catch{fail('Check individual allocations');}
      if(type==='Transportation'&&row.members.length>row.details.seats)fail('Not enough seats');
      if(type==='Flight'){
        if(input.travellers)limitList(input.travellers,151,'passenger details');
        row.travellers=row.members.map(movementId=>{
          const data=input.travellers?.find?.(t=>t.movementId===movementId)||existing?.travellers?.find(t=>t.movementId===movementId)||{};
          return {movementId,travelCue:text(data.travelCue),pnr:text(data.pnr),option:text(data.option,500),
            fare:integer(data.fare??0,0,1e12,'passenger fare')};
        });
      }
      row.pic=text(input.pic);
      row.approvalEvidence=text(input.approvalEvidence);
      row.estimate=integer(input.estimate??existing?.estimate??cost,0,1e12,'estimate');
      const threshold=s.limits?.[type+':'+row.currency];
      const signature=approvalSignature(row);
      row.approval=existing?.approval?.signature===signature?existing.approval:null;
      if(status!=='Cancelled'&&['Confirmed','Completed'].includes(status)&&threshold!=null&&cost>threshold&&!row.approval)fail('Save request and obtain approval first');
      row.version=(existing?.version||0)+1;
      // A revised passenger or ticket reference requires another invoice check.
      const ticketKey=b=>JSON.stringify([b.reference,b.details?.travelCue,b.details?.pnr,b.members,
        b.travellers?.map(t=>[t.movementId,t.travelCue,t.pnr])]);
      const ticketChanged=type==='Flight'&&existing&&ticketKey(existing)!==ticketKey(row);
      const linked=new Set([...(existing?.members||[]),existing?.movementId,...row.members].filter(Boolean));
      delete r.review;
      if(existing){
        (existing.changes??=[]).push({by:ctx.actor,at:ctx.now,previous:{...existing,changes:undefined}});
        if(cancelling)existing.status='Cancelled';
        else Object.assign(existing,row);
      }else s.bookings.push(row);
      for(const line of s.financial.filter(f=>f.bookingId===row.id)){
        if(type==='Hotel'&&!cancelling&&line.bookingType!==row.details.bookingType){line.bookingType=row.details.bookingType;line.status='Pending';}
        if(cancelling||ticketChanged||row.cost!==line.amount||row.currency!==line.currency||row.vendor!==line.vendor)line.status='Pending';
      }
      if (linked.size && !immutable(r)) {
        for (const task of s.tasks.filter(t=>linked.has(t.movementId) && (t.bookingType || t.service)===type)) syncBookingTask(s,task);
      }
      if(type==='Medical'&&!immutable(r))generate(s,r,ctx);
      id=row.id;break;
    }
    case 'contact': {
      const existing=input.id ? one(s.contacts,input.id,'Contact') : null;
      const email=text(input.email);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Invalid email address');
      const workflowRole=choice(input.workflowRole ?? existing?.workflowRole ?? '',['',...Object.keys(workflowContacts)],'workflow contact');
      if (workflowRole && s.contacts.some(contact=>contact.id!==existing?.id && contact.workflowRole===workflowRole)) fail('This workflow already has a named contact');
      const row={id:existing?.id || ctx.id(),name:required(input.name,'Contact name'),organization:text(input.organization),
        role:text(input.role),email,phone:text(input.phone),remarks:text(input.remarks,800),workflowRole};
      if (existing) Object.assign(existing,row);else s.contacts.push(row);
      id=row.id;break;
    }
    case 'emergency': {
      const existing=input.id ? one(s.emergencies,input.id,'Emergency job') : null;
      const person=input.personId ? one(s.people,input.personId,'Personnel') : null;
      const status=choice(input.status || 'Open',['Open','Coordinating','Resolved'],'emergency status');
      const row={id:existing?.id || ctx.id(),personId:person?.id || '',reportedAt:existing?.reportedAt || ctx.now,
        location:required(input.location,'Incident location',160),facility:text(input.facility),status,
        pic:text(input.pic),remarks:text(input.remarks,700),outcome:status==='Resolved'?required(input.outcome,'Response outcome',700):text(input.outcome,700)};
      if (existing) Object.assign(existing,row);else s.emergencies.push(row);
      for (const [code,title] of emergencyWorkflow) {
        const task=addTask(s,{key:'emergency:'+row.id+':'+code,title,rotationId:'',movementId:'',emergencyId:row.id,
          due:'',documentKind:'Medical',externalContact:contactFor(s,'emergency'),mandatory:false,preparation:false,priority:'Urgent'},ctx);
        if (code==='received' && !existing) {task.status='Completed';task.completion=ctx.now;}
      }
      id=row.id;break;
    }
    case 'remove-ticket': {
      const doc=one(s.documents,input.id,'Ticket');
      const task=one(s.tasks,doc.taskId,'Task');
      writableRotation(s,task.rotationId);
      const files=flightTickets(s.documents,task.id);
      if(task.workflow!=='Flight'||!/-ticket$/.test(task.key)||files.at(-1)?.id!==doc.id)fail('Invalid flight ticket');
      id=doc.id;
      s.documents=s.documents.filter(d=>!files.includes(d));
      break;
    }
    case 'document': {
      const person=input.personId ? one(s.people,input.personId,'Personnel') : null;
      const task=input.taskId ? one(s.tasks,input.taskId,'Task') : null;
      if(input.ticketInvoice){
        const invoice=input.ticketInvoice;
        const move=s.movements.find(m=>m.id===task?.movementId&&m.active);
        if(!move||!person||move.personId!==person.id||!input.file||input.kind!=='Personal'||
          task.workflow!=='Flight'||!/-ticket$/.test(task.key)||task.withdrawn||ended(task)||
          !invoice.cue||invoice.rotationId!==task.rotationId||move.rotationId!==task.rotationId||
          invoice.movementId!==move.id)fail('Select a flight for the ticket passenger');
        const billed=applyFvsb(s,{action:'financial',input:invoice},ctx);
        const line=one(billed.state.financial,billed.result.id,'Invoice');
        const saved=one(billed.state.bookings,line.bookingId,'Flight');
        if(saved.movementId!==move.id&&!saved.members?.includes(move.id))fail('Ticket passenger must be on the flight');
        const doc=applyFvsb(billed.state,{action:'document',input:{taskId:task.id,personId:person.id,
          kind:'Personal',file:input.file,label:input.label,ticketFields:input.ticketFields,ticketBookingId:saved.id}},ctx);
        Object.assign(doc.state.documents.find(d=>d.id===doc.result.id),{bookingId:saved.id,invoiceId:line.id});
        doc.result.bookingId=saved.id;
        return doc;
      }
      const taskPerson=s.movements.find(m=>m.id===task?.movementId)?.personId || task?.personId;
      if (person && taskPerson && person.id!==taskPerson) fail('The attachment must belong to the task personnel');
      if (task?.rotationId) writableRotation(s,task.rotationId);
      if (!person && !task) fail('Select personnel or a task');
      const kind=choice(input.kind,['Visa','Work Permit','Urgent Work Permit','Training','Medical','Personal','Attachment'],'document type');
      const issuedOn=date(input.issuedOn,'document issue date',true);
      const standardPermit=['Visa','Work Permit'].includes(kind);
      const expiry=kind==='Medical'&&issuedOn?examLimit(issuedOn):
        date(input.expiry,'document expiry',true) || (standardPermit && issuedOn ? minusMonths(issuedOn,-s.policy.permitValidityMonths) : '');
      if (issuedOn && expiry && expiry<issuedOn) fail('Expiry must be on or after the issue date');
      if (isPermit(kind) && (!expiry || !person)) fail('Permit and visa records need personnel and an expiry date');
      id=ctx.id();
      let bookingId='',ticketFields;
      if(task?.workflow==='Flight'&&/-ticket$/.test(task.key)&&kind==='Personal'&&input.file){
        const move=one(s.movements,task.movementId,'Movement');
        if(person?.id!==move.personId||!move.active||task.withdrawn||ended(task))fail('Invalid ticket passenger');
        if(input.ticketBookingId){
          const b=one(s.bookings,input.ticketBookingId,'Flight');
          if(b.rotationId!==task.rotationId||b.type!=='Flight'||b.status==='Cancelled'||(b.movementId!==move.id&&!b.members?.includes(move.id)))fail('Invalid flight booking');
          bookingId=b.id;
        }
        const f=input.ticketFields;
        if(f?.flightNo&&f.date&&clock(f.time)&&clock(f.arrivalTime)&&/^[A-Z]{3}$/.test(f.origin)&&/^[A-Z]{3}$/.test(f.destination)){
          ticketFields={...bookingDetails(s,'Flight',{details:f},null,move),date:date(f.date,'flight date'),time:f.time};
        }
        if(!bookingId&&input.attachTicket){
          const matches=s.bookings.filter(b=>b.rotationId===task.rotationId&&b.type==='Flight'&&b.status!=='Cancelled'&&(b.movementId===move.id||b.members?.includes(move.id)));
          if(matches.length>1)fail('Select a flight');
          if(!matches.length){
            const saved=applyFvsb(s,{action:'booking',input:{rotationId:task.rotationId,movementId:move.id,type:'Flight',
              date:ticketFields?.date||one(s.rotations,task.rotationId,'Rotation').date,status:'Planned',vendor:'Travel Cue',pic:ctx.actor}},ctx);
            return applyFvsb(saved.state,{action:'document',input:{...input,ticketBookingId:saved.result.id}},ctx);
          }
          bookingId=matches[0].id;
        }
        const old=flightTickets(s.documents,task.id);
        s.documents=s.documents.filter(d=>!old.includes(d));
      }
      s.documents.push({id,...(ticketFields?{ticketFields}:{}),...(bookingId?{bookingId}:{}),personId:person?.id || '',taskId:task?.id || '',kind,expiry,issuedOn,
        label:required(input.label,'Document reference'),file:Boolean(input.file),createdAt:ctx.now});
      regen(s,person?.id,ctx);break;
    }
    case 'recurring': {
      const entered=required(input.service,'Service');
      const service=key(entered)==='TRUEVISIONS'?'TrueVisions':entered;
      const year=integer(input.year,2000,2099,'renewal year');
      const month=service==='TrueVisions' ? s.policy.trueVisionsMonth : integer(input.month,1,12,'renewal month');
      const dueDay=service==='TrueVisions' ? s.policy.trueVisionsDay : integer(input.day,1,28,'renewal day');
      const {row,task}=scheduleRenewal(s,service,year,month,dueDay,ctx);
      id=row.id;result={taskId:task.id};break;
    }
    case 'recurring-charge': {
      const row=one(s.recurring,input.id,'Recurring service');
      row.invoice={reference:required(input.reference,'Invoice reference'),amount:integer(input.amount,0,1e12,'invoice amount'),
        currency:choice(input.currency || 'THB',['THB','USD','SGD','EUR','GBP'],'currency')};
      const task=s.tasks.find(task=>task.key==='recurring:'+row.id+':invoice');
      if (task && !task.withdrawn) {task.status='Completed';task.completion=task.completion || ctx.now;}
      id=row.id;break;
    }
    case 'remove-invoice': {
      const line=one(s.financial,input.id,'Invoice');
      const r=writableRotation(s,line.rotationId);
      const b=one(s.bookings,line.bookingId,'Booking');
      if(b.rotationId!==r.id||b.status==='Cancelled'||!['Flight','Hotel','Transportation'].includes(b.type))fail('Invalid invoice booking');
      if(line.status!=='Pending')fail('กรุณายกเลิกการกระทบยอดก่อนลบ Invoice');
      id=line.id;
      s.financial=s.financial.filter(item=>item!==line);
      for(const doc of s.documents)if(doc.invoiceId===id)delete doc.invoiceId;
      delete r.review;
      break;
    }
    case 'financial': {
      const r=writableRotation(s,input.rotationId);
      if(input.serviceInvoice&&input.newRide){
        const m=movementFor(s,input,r);
        if(input.id||input.bookingId||input.cue||!m||m.executed||immutable(r))fail('Select an open rotation for this transfer');
        if(s.bookings.some(b=>b.type==='Transportation'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id))))fail('เลือกรายการรถที่มีอยู่แล้ว');
        const {date:day,time,pickup,destination,provider}=input.newRide;
        const draft=applyFvsb(s,{action:'booking',input:{
          type:'Transportation',rotationId:r.id,movementId:m.id,status:'Planned',date:day,time,
          currency:input.currency,vendor:input.vendor,pic:ctx.actor,
          details:{pickup:required(pickup,'From'),destination:required(destination,'To'),provider:choice(provider,['GAC','Sub'],'Provided by')}
        }},ctx);
        return applyFvsb(draft.state,{action:'financial',input:{...input,newRide:null,bookingId:draft.result.id}},ctx);
      }
      // Create the first planned flight and invoice atomically when the invoice arrives first.
      if(input.cue&&!input.bookingId&&!input.id){
        const m=movementFor(s,input,r);
        if(!m||s.bookings.some(b=>b.type==='Flight'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id))))fail('Select an existing flight');
        const plan=flightPlan(s.policy,r.date,m,one(s.people,m.personId,'Personnel'));
        const draft=applyFvsb(s,{action:'booking',input:{rotationId:r.id,movementId:m.id,type:'Flight',date:plan.travelDate,
          currency:input.currency,vendor:'Travel Cue',status:'Planned',pic:ctx.actor}},ctx);
        return applyFvsb(draft.state,{action:'financial',input:{...input,bookingId:draft.result.id}},ctx);
      }
      const existing=input.id ? one(s.financial,input.id,'Reconciliation line') : null;
      if (existing && existing.rotationId!==r.id) fail('Reconciliation line belongs to another rotation');
      const booking=input.bookingId ? one(s.bookings,input.bookingId,'Booking') : null;
      if (booking && booking.rotationId!==r.id) fail('Booking belongs to another rotation');
      const row={id:existing?.id || ctx.id(),rotationId:r.id,bookingId:booking?.id || '',vendor:required(input.vendor,'Vendor'),
        reference:text(input.reference),amount:integer(input.amount,0,1e12,'amount in minor units'),
        currency:choice(input.currency || 'THB',['THB','USD','SGD','EUR','GBP'],'currency'),
        status:choice(input.status,['Pending','Reconciled'],'reconciliation status'),remarks:text(input.remarks,1000)};
      if(input.serviceInvoice){
        if(!booking||!['Hotel','Transportation'].includes(booking.type)||booking.status==='Cancelled'||existing&&existing.bookingId!==booking.id)fail('Select an active hotel or transfer');
        row.bookingType=choice(input.bookingType??existing?.bookingType??booking.details?.bookingType??'Crew change',invoiceBookingTypes,'booking type');
        if(booking.type==='Hotel')booking.details.bookingType=row.bookingType;
        row.documentDate=date(input.documentDate,'invoice date');
        row.reference=required(input.reference,'Document No.');
        row.serviceTaxes=integer(input.serviceTaxes??0,0,row.amount,'service invoice taxes');
        if(existing?.bookingType!==row.bookingType||existing?.documentDate!==row.documentDate||existing?.serviceTaxes!==row.serviceTaxes)delete r.review;
      }
      if(existing?.serviceTaxes!=null&&!input.serviceInvoice&&(existing.amount!==row.amount||existing.bookingId!==row.bookingId||existing.currency!==row.currency))fail('กรุณาแก้ไขยอดผ่านแท็บ Invoice ของบริการ');
      if(input.cue){
        if(booking?.type!=='Flight'||booking.status==='Cancelled'||existing&&existing.bookingId!==booking.id)fail('Select an active flight');
        const c=input.cue;
        row.reference=required(input.reference,'Document No.');
        row.cue={bookingType:choice(c.bookingType,invoiceBookingTypes,'booking type'),documentDate:date(c.documentDate,'document date'),
          passenger:required(c.passenger,'Passenger name',500),flightDetails:required(c.flightDetails,'Flight details',1000),
          fare:integer(c.fare,0,1e12,'amount'),taxes:integer(c.taxes,0,1e12,'taxes'),credit:integer(c.credit,0,1e12,'credit note')};
        if(row.amount!==row.cue.fare+row.cue.taxes-row.cue.credit)fail('Invalid Travel Cue total');
        row.status='Pending';
        delete r.review;
      }else if(existing?.cue&&(existing.amount!==row.amount||existing.currency!==row.currency||existing.bookingId!==row.bookingId)){
        fail('แก้ไขยอดเงินและสกุลเงินผ่าน Travel Cue · Invoice');
      }
      if (row.status==='Reconciled'&&!row.reference) fail('Invoice or reconciliation reference is required');
      if(booking && row.status==='Reconciled' && (booking.currency!==row.currency || booking.cost!==row.amount) && !row.remarks)fail('Explain invoice variance');
      if(booking && s.financial.some(f=>f!==existing&&f.bookingId===booking.id))fail('Already linked to a ledger line');
      if(!existing||['amount','bookingId','currency','vendor','reference'].some(k=>existing[k]!==row[k]))delete r.review;
      if (existing) Object.assign(existing,row);else s.financial.push(row);
      id=row.id;break;
    }
    default: fail('Unknown FVSB command');
  }
  if (['document','policy'].includes(command.action)) syncDocumentRenewals(s,ctx);
  const year=Number(ctx.now.slice(0,4));
  if (s.policy.trueVisionsEnabled && year>=2000 && year<2099) {
    for (const renewalYear of [year,year+1]) {
      scheduleRenewal(s,'TrueVisions',renewalYear,s.policy.trueVisionsMonth,s.policy.trueVisionsDay,ctx,true);
    }
  } else if (command.action==='policy') {
    const automated=new Set(s.recurring.filter(row=>row.automatic).map(row=>row.id));
    for (const task of s.tasks) if ((automated.has(task.recurringId) ||
      task.key.startsWith('recurring:') && automated.has(task.key.slice('recurring:'.length))) && !satisfied(task)) task.withdrawn=true;
  }
  if (!['phase','financial'].includes(command.action)) {
    for (const r of s.rotations) if (r.phase==='Ready'&&!readiness(s,r.id).ready) r.phase='Services';
  }
  return {state:s,result:{id,...result}};
}

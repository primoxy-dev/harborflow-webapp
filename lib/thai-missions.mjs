// Public office contacts only. A saved document snapshot is never silently refreshed.
const officialMissionSource=/(^|\.)(thaiembassy\.org|mfa\.go\.th|thaiembassy\.at|thaiembassy\.fr|government\.se|thaiembbeij\.org|thaiembassyjakarta\.com)$/;
export function missionContactLines(mission){
 if(!mission)return [];
 return [mission.name,mission.address,mission.phone&&'Tel: '+mission.phone,mission.fax&&'Fax: '+mission.fax,
  mission.emails?.general?.length&&'Email (general inquiries): '+mission.emails.general.join(' / '),
  mission.emails?.visa?.length&&'Email (visa inquiries): '+mission.emails.visa.join(' / ')].filter(Boolean);
}
export function validateMissionDirectory(records){
 if(!Array.isArray(records))throw Error('Invalid mission directory');
 const ids=new Set();
 for(const r of records){
  if(!r.id||ids.has(r.id)||!r.name||!['embassy','consulate-general'].includes(r.kind)||!['verified','incomplete'].includes(r.status))throw Error('Invalid or duplicate mission');
  ids.add(r.id);let url;try{url=new URL(r.sourceUrl);}catch{throw Error('Invalid mission source');}
  if(!['http:','https:'].includes(url.protocol))throw Error('Invalid mission source');
  if(r.status==='verified'&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.verifiedAt)||!officialMissionSource.test(url.hostname)||!r.address||!r.phone))throw Error('Verified mission requires official contact evidence');
  if(!r.emails||!Array.isArray(r.emails.general)||!Array.isArray(r.emails.visa))throw Error('Invalid mission emails');
 }
 return records;
}
export function selectedMission(id,snapshot,directory){
 if(snapshot&&(snapshot.id===id||snapshot.name===id))return structuredClone(snapshot);
 const mission=directory.find(r=>r.id===id||r.name===id);
 return mission?structuredClone(mission):null;
}
export function missionSourceUrl(value){
 try{
  const url=new URL(value);
  return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';
 }catch{return '';}
}
const contactFields=['address','phone','fax'];
const emailFields=['general','visa'];
export function canFillMissionContacts(current,latest){
 if(!current||current.id!==latest?.id)return false;
 return contactFields.some(key=>!current[key]?.trim()&&latest[key])
  ||emailFields.some(key=>!current.emails?.[key]?.length&&latest.emails?.[key]?.length);
}
export function fillMissingMissionContacts(current,latest){
 if(!canFillMissionContacts(current,latest))return current;
 const filled=structuredClone(current);
 for(const key of contactFields)if(!filled[key]?.trim())filled[key]=latest[key]||'';
 filled.emails??={};
 for(const key of emailFields)if(!filled.emails[key]?.length)filled.emails[key]=[...(latest.emails?.[key]||[])];
 filled.sourceUrl=latest.sourceUrl;
 return filled;
}

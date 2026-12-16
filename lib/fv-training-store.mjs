import {randomUUID} from 'node:crypto';
import {json} from './harborflow.mjs';
import {uuid} from './operations.mjs';
import {crewDetailsRoute} from './operation-crew-details-store.mjs';
import {rosterPeople,validRecords} from './fv-certificates.mjs';

export async function trainingRecords({sql,login,grant,input}){
 const source=await crewDetailsRoute({sql,login,grant,input:{action:'crewDetails'}});
 if(!source.ok)return source;
 const {roster,editable}=await source.json();
 const people=rosterPeople(roster?.rows||[]);
 const write=input.action==='saveFvTraining';
 if(write&&!editable)return json({error:'Crew edit permission required'},403);
 if(write&&(!validRecords(input.records)||!input.records.length||!(input.revision===null||typeof input.revision==='string'&&uuid(input.revision))))return json({error:'ตรวจสอบชื่อซ้ำและข้อมูลใบรับรอง'},400);
 await sql.query('CREATE TABLE IF NOT EXISTS operation_fv_training (login text PRIMARY KEY, records jsonb NOT NULL, revision uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
 let result;
 if(!write){
   [result]=await sql.query('SELECT records,revision,updated_at FROM operation_fv_training WHERE login=$1',[login]);
 }else{
   const params=[login,JSON.stringify(input.records),randomUUID()];
   const returning=' RETURNING records, revision, updated_at';
   [result]=input.revision===null?
     await sql.query('INSERT INTO operation_fv_training(login,records,revision) VALUES ($1,$2::jsonb,$3) ON CONFLICT DO NOTHING'+returning,params):
     await sql.query('UPDATE operation_fv_training SET records=$2::jsonb,revision=$3,updated_at=now() WHERE login=$1 AND revision=$4'+returning,[...params,input.revision]);
   if(!result)return json({error:'ข้อมูลถูกแก้ไขจากที่อื่น กรุณาเปิดหน้าใหม่'},409);
 }
 return json({people,editable,records:[],revision:null,...result});
}

import {hoChanges,neededTabs,planKantary} from './fvsb-kantary-plan.mjs';
import {kantaryClient} from './fvsb-kantary-google.mjs';
import {crewTelephone} from './fvsb-mail.mjs';

export function kantaryJob(previous,state,input,today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date())){
  const changes=input.hoReview?[]:hoChanges(previous.schedule,state.schedule,today,input);
  // The destination may already exist in both planner revisions.
  for(const {personId,from,to} of state.revisions?.at(-1)?.hoMoves||[]){
    if(!personId||from<today)continue;
    if(input.hoReview){
      const row=(sc,d)=>(sc.archivedMonths?.[d.slice(0,7)]||sc).people.find(p=>p.personId===personId);
      const old=row(previous.schedule,from),next=row(state.schedule,to);
      changes.push({id:personId,name:next.name,company:next.company,oldName:old.name,removed:[from],added:[to]});
    }else{
      const c=changes.find(x=>x.id===personId&&x.removed.includes(from));
      if(c&&!c.added.includes(to))c.added.push(to);
    }
  }
  return changes.length?{revision:state.schedule.revision,changes}:null;
}

// Process imports in commit order. An interrupted worker's lease expires automatically.
export async function drainKantary(sql,connect=kantaryClient){
  let client,review=0,count=0;
  for(let i=0;i<4;i++){
    const [job]=await sql.query(`UPDATE fvsb_kantary_queue SET lease_until=now()+interval '60 seconds'
      WHERE seq=(SELECT min(seq) FROM fvsb_kantary_queue)
      AND (lease_until IS NULL OR lease_until<now()) RETURNING seq,payload`);
    if(!job){
      const [pending]=await sql.query('SELECT seq FROM fvsb_kantary_queue LIMIT 1');
      return {ok:!pending,review,count};
    }
    try{
      client??=await connect();
      const {changes}=job.payload;
      const sheets=await client.read(neededTabs(changes));
      const {requests,review:issues}=planKantary(job.payload,sheets);
      if(requests.length)await client.write(requests);
      review+=issues;
      count+=changes.length;
      await sql.query('DELETE FROM fvsb_kantary_queue WHERE seq=$1',[job.seq]);
    }catch{
      await sql.query('UPDATE fvsb_kantary_queue SET lease_until=NULL WHERE seq=$1',[job.seq]);
      return {ok:false,review,count};
    }
  }
  return {ok:!(await sql.query('SELECT seq FROM fvsb_kantary_queue LIMIT 1')).length,review,count};
}

export function addPhones(job,state,roster){
  for(const change of job.changes){
    const person=state.people.find(p=>p.id===change.id);
    if(person)change.phone=crewTelephone(roster,person)||person.phone||'';
  }
}

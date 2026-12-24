// Patches are valid only against the exact revision and permission scope.
export function changes(before,after){
  const set={},rows={},drop=[];
  for(const key of Object.keys(before))if(!Object.hasOwn(after,key))drop.push(key);
  for(const [key,value] of Object.entries(after)){
    const old=before[key];
    if(Array.isArray(old)&&Array.isArray(value)){
      const entries=[];
      value.forEach((v,i)=>{if(JSON.stringify(old[i])!==JSON.stringify(v))entries.push([i,v]);});
      if(!entries.length&&value.length===old.length)continue;
      if(entries.length<32&&value.length>=old.length){rows[key]=entries;continue;}
    }else if(JSON.stringify(old)===JSON.stringify(value))continue;
    set[key]=value;
  }
  return {set,rows,drop};
}
export function mergeChanges(record,next){
  if(!next.patch)return next;
  if(!record||record.revision!==next.base||record.scope!==next.scope)
    throw Error('ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่');
  const state={...record.state,...next.patch.set};
  for(const key of next.patch.drop)delete state[key];
  for(const [key,entries] of Object.entries(next.patch.rows)){
    state[key]=state[key].slice();
    for(const [i,row] of entries)state[key][i]=row;
  }
  const {base,patch,...rest}=next;
  return {...rest,state};
}

const params=new URLSearchParams(location.hash.slice(1)),label=document.querySelector('p');
history.replaceState(null,'',location.pathname);
async function read(res){
 const data=await res.json();
 if(!res.ok)throw Error(data.error||'โปรดเข้าสู่ระบบ HarborFlow');
 return data;
}
try{
 const {owner,editable,scope,revision,plannerRevision}=await read(await fetch('/api/operations?action=fvsb.trainingPlan',{cache:'no-store'}));
 if(!owner||!editable)throw Error('ต้องใช้บัญชีผู้ดูแล FVSB');
 const code=params.get('code'),state=params.get('state');
 if(!code&&params.get('start')!=='1')throw Error('ไม่ได้รับการอนุญาต');
 const data=await read(await fetch('/api/operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'fvsb.trainingTools',op:code?'driveFinish':'driveStart',scope,revision,plannerRevision,code,state})}));
 if(data.url)location.replace(data.url);
 else label.textContent='เชื่อม Google Drive สำหรับ Training แล้ว · เปิด Training Planner ใหม่เพื่อใช้งาน';
}catch(e){label.textContent=e.message}

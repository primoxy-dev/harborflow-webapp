// Wall clock deadlines also cover sleeping mobile tabs. Activity never postpones
// a scheduled foreground check, even while the user scrolls continuously.
export const batchMs=300;
export const activeMs=60000, idleMs=180000, slowMs=300000, stopMs=900000;

export function adaptiveSync(root,check,{now=Date.now,win=window,doc=document}={}){
  let lastInput=now(),lastCheck=lastInput,timer,closed=false;
  const controller=new AbortController();
  const visible=()=>!doc.hidden&&win.navigator.onLine!==false&&root.getClientRects().length>0;
  function run(force=false){
    win.clearTimeout(timer);
    if(closed)return;
    if(!root.isConnected)return dispose();
    if(!visible())return;
    const time=now(),idle=time-lastInput;
    if(idle>=stopMs)return;
    const period=idle>=idleMs?slowMs:activeMs;
    if(force||time-lastCheck>=period){
      lastCheck=time;
      check();
    }
    const next=Math.min(lastCheck+period,lastInput+stopMs);
    timer=win.setTimeout(()=>run(),Math.max(1,next-time));
  }
  function activity(){
    const elapsed=now()-lastInput;
    lastInput=now();
    if(elapsed>=idleMs)run(now()-lastCheck>=activeMs);
  }
  function resume(){
    lastInput=now();
    run(true);
  }
  const options={capture:true,passive:true,signal:controller.signal};
  for(const event of ['pointerdown','keydown','input','scroll','wheel','touchstart'])
    root.addEventListener(event,activity,options);
  doc.addEventListener('visibilitychange',resume,options);
  win.addEventListener('online',resume,options);
  win.addEventListener('offline',()=>run(),options);
  win.addEventListener('pageshow',event=>{if(event.persisted)resume();},options);
  const observer=new win.MutationObserver(()=>{
    if(!visible())win.clearTimeout(timer);
    else if(!wasVisible)resume();
    wasVisible=visible();
  });
  let wasVisible=visible();
  observer.observe(root,{attributes:true,attributeFilter:['style','class','hidden']});
  function dispose(){
    closed=true;
    controller.abort();
    observer.disconnect();
    win.clearTimeout(timer);
  }
  run();
  return dispose;
}

// Per-view memory only. Share concurrent reads, never reuse failures or a different account.
export function recentReads(now=Date.now){
  const entries=new Map();
  return {
    clear:()=>entries.clear(),
    read(key,fetchValue){
      const cached=entries.get(key);
      if(cached&&cached.until>now())return cached.promise;
      const entry={until:now()+activeMs};
      entry.promise=Promise.resolve().then(fetchValue).catch(error=>{
        if(entries.get(key)===entry)entries.delete(key);
        throw error;
      });
      entries.set(key,entry);
      if(entries.size>48)entries.delete(entries.keys().next().value);
      return entry.promise;
    }
  };
}

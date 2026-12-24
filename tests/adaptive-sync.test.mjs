import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptiveSync,batchMs} from '../lib/adaptive-sync.mjs';

function simulation(){
  const root=new EventTarget(),win=new EventTarget(),doc=new EventTarget(),hits=[];
  let time=0,next,observe,shown=true;
  root.isConnected=true;
  root.getClientRects=()=>shown?[1]:[];
  win.navigator={onLine:true};
  win.MutationObserver=class {constructor(cb){observe=cb}observe(){}disconnect(){}};
  win.setTimeout=(cb,ms)=>{next={cb,time:time+ms};return 1};
  win.clearTimeout=()=>{next=null};
  const stop=adaptiveSync(root,()=>hits.push(time/1000),{win,doc,now:()=>time});
  function advance(seconds){
    const end=time+seconds*1000;
    while(next&&next.time<=end){
      time=next.time;
      const {cb}=next;
      next=null;cb();
    }
    time=end;
  }
  return {advance,hits,win,doc,root,stop,show:v=>{shown=v;observe()},
    touch:()=>root.dispatchEvent(new Event('pointerdown'))};
}
test('continuous activity does not suppress checks; 60 per hour',()=>{
  const s=simulation();
  for(let i=0;i<360;i++){s.advance(10);s.touch()}
  assert.equal(s.hits.length,60);
  assert.equal(batchMs,300);
  s.stop();s.advance(900);s.touch();assert.equal(s.hits.length,60);
});
test('idle for an hour slows then stops; first action wakes immediately',()=>{
  const s=simulation();
  s.advance(3600);
  assert.deepEqual(s.hits,[60,120,420,720]);
  s.touch();s.touch();assert.equal(s.hits.length,5);
  s.advance(60);assert.equal(s.hits.at(-1),3660);
});
test('inactive workspace, offline and background tabs do not send scheduled checks',()=>{
  const s=simulation();
  s.show(false);s.advance(3600);assert.equal(s.hits.length,0);
  s.show(true);s.show(true);assert.equal(s.hits.length,1);
  s.doc.hidden=true;s.doc.dispatchEvent(new Event('visibilitychange'));
  s.advance(600);assert.equal(s.hits.length,1);
  s.doc.hidden=false;s.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(s.hits.length,2);
  s.win.navigator.onLine=false;s.win.dispatchEvent(new Event('offline'));
  s.advance(600);assert.equal(s.hits.length,2);
  s.win.navigator.onLine=true;s.win.dispatchEvent(new Event('online'));
  assert.equal(s.hits.length,3);
});

test('lookup reuse is bounded by scope, expiry, explicit refresh and failed requests',async()=>{
  const {recentReads}=await import('../lib/adaptive-sync.mjs');
  let ms=0,calls=0;
  const cache=recentReads(()=>ms);
  const read=(key='demo:crew1')=>cache.read(key,async()=>++calls);
  assert.deepEqual(await Promise.all([read(),read(),read()]),[1,1,1]);
  assert.equal(await read('other:crew1'),2);
  ms=60000;
  assert.equal(await read(),3);
  cache.clear();
  assert.equal(await read(),4);
  await assert.rejects(cache.read('failed',async()=>{throw Error('offline')}));
  assert.equal(await read('failed'),5);
});

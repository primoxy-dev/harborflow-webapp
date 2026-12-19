import test from 'node:test';
import assert from 'node:assert/strict';
import {flightSearch,freeQuota,flightsFrom} from '../lib/fvsb-search.mjs';
import {fvsbRoute} from '../lib/fvsb-api.mjs';

const account={plan_name:'Free Plan',plan_monthly_price:0,account_status:'Active',searches_per_month:250,plan_searches_left:10,this_month_usage:240,this_hour_searches:1};
const date='2099-01-05';
const flight={flight_number:'FD 3520',airline:'Example',departure_airport:{id:'DMK',time:date+' 15:00'},arrival_airport:{id:'BFV',time:date+' 16:00'}};
const results={best_flights:[{flights:[flight],price:2000}],other_flights:[{flights:[flight],price:1800},{flights:[flight,flight],price:1500}]};
test('only free plan credits and matching nonstop flights are used',()=>{
  assert.equal(freeQuota({...account,plan_monthly_price:25}),null);
  assert.equal(freeQuota({...account,plan_name:'Starter'}),null);
  assert.equal(freeQuota({...account,plan_searches_left:0,extra_credits:100}).left,0);
  assert.equal(freeQuota({...account,this_hour_searches:50}).hourly,0);
  assert.deepEqual(flightsFrom(results,'BKK,DMK','BFV',date),[{date,line:'FD3520 DMK BFV 1500 1600',price:1800,airline:'Example',arrivalDate:date}]);
  assert.deepEqual(flightsFrom(results,'BKK','BFV',date),[]);
});
test('only an owner may configure SerpApi',async()=>{
  const response=await fvsbRoute({sql:{query:async()=>[{role:'coordinator',personal:true}]},grant:{role:'editor',crewView:true},login:'user',input:{action:'fvsb.flights',op:'connect'}});
  assert.equal(response.status,403);
});
test('encrypted configuration, lease, zero credits, provider failure and shared cache',async t=>{
  const prev=process.env.SERPAPI_API_KEY;
  delete process.env.SERPAPI_API_KEY;
  t.after(()=>{if(prev!==undefined)process.env.SERPAPI_API_KEY=prev;});
  const token='test'.repeat(16),key=Buffer.alloc(32,7);
  let secret=null,cache={},busy=false,requests=0,credits=10;
  const sql={async query(q,args){
    if(q.startsWith('SELECT'))return [{secret,cache}];
    if(q.startsWith('INSERT'))return busy?[]:[{secret,cache}];
    if(q.includes('SET secret'))secret=args[0];
    if(q.includes('SET cache'))cache=JSON.parse(args[0]);
    return [];
  }};
  const run=async(op,extra={})=>flightSearch(sql,{op,...extra},key,'owner');
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url.searchParams.get('api_key'),token);
    if(url.pathname==='/account.json')return Response.json({...account,plan_searches_left:credits});
    assert.equal(url.searchParams.get('departure_id'),'BKK,DMK');
    assert.ok(!url.href.includes('person-secret'));
    requests++;
    return Response.json(results);
  });
  assert.equal((await (await run('status')).json()).connected,false);
  assert.equal((await run('connect',{token})).status,200);
  assert.ok(secret&&!secret.includes(token));
  const payload={from:'BKK,DMK',to:'BFV',date,id:'person-secret'};
  busy=true;
  assert.equal((await run('search',payload)).status,429);
  busy=false;
  assert.equal((await (await run('search',payload)).json()).quota.left,9);
  const id='BKK,DMK:BFV:'+date;
  cache[id].at-=5*3600000;
  assert.ok((await (await run('status',payload)).json()).results[id]);
  assert.deepEqual((await (await run('status',{...payload,to:'UTH'})).json()).results,{});
  credits=0;
  assert.equal((await (await run('search',payload)).json()).cached,true);
  assert.equal((await (await run('search',{...payload,to:'UTH'})).json()).limited,true);
  cache[id].at-=3600000;
  assert.equal((await (await run('search',payload)).json()).limited,true);
  assert.equal(requests,1);
  globalThis.fetch.mock.mockImplementation(async()=>{throw Error(token)});
  const failure=await run('status');
  assert.equal(failure.status,502);
  assert.ok(!(await failure.text()).includes(token));
});

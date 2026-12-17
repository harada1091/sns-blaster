import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectGsc,period,runGsc} from '../gsc.mjs';

const base='https://www.googleapis.com/webmasters/v3/sites';
const token='TOKEN_FOR_LOCAL_TEST_ONLY';
const args={start:'2026-11-01',end:'2026-11-28',token};
const row={clicks:0,impressions:4,position:2.5,ctr:0};
const property=channel=>({siteUrl:'sc-creator-profile:'+channel+'.com/user/ABC',permissionLevel:'siteRestrictedUser',platformProperty:{platform:channel,handle:'@test-'+channel}});
const result=(data,status=200)=>Response.json(data,{status});
test('GSC uses inclusive PT dates across DST and year boundaries',()=>{
  assert.deepEqual(period(new Date('2026-03-10T05:00:00Z')),{start:'2026-02-07',end:'2026-03-06'});
  assert.deepEqual(period(new Date('2027-01-01T08:01:00Z')),{start:'2026-12-02',end:'2026-12-29'});
});
test('Reads only four platform properties, no unverified sites, deduplicates and keeps Google totals',async()=>{
  const channels=['instagram','tiktok','x','youtube'];
  const ig=property('instagram'),other=property('x');other.permissionLevel='siteUnverifiedUser';
  const siteEntry=[other,{siteUrl:'sc-domain:example.com'},property('facebook'),...channels.map(property),ig];
  const calls=[];
  const data=await collectGsc({...args,fetcher:async(url,opt)=>{
    assert.equal(opt.headers.Authorization,'Bearer '+token);assert.equal(opt.redirect,'error');
    if(url===base){assert.equal(opt.method,'GET');return result({siteEntry})}
    const body=JSON.parse(opt.body);
    assert.equal(opt.method,'POST');assert.equal(body.startDate,args.start);assert.equal(body.endDate,args.end);
    assert.equal(body.type,'web');calls.push(url);
    const channel=channels.find(c=>url===base+'/'+encodeURIComponent(property(c).siteUrl)+'/searchAnalytics/query');
    assert.ok(channel);
    const dim=body.dimensions?.[0];
    if(!dim)return result({rows:[row]});
    if(dim==='date'){
      assert.equal(body.rowLimit,28);
      return result({rows:[{...row,keys:[args.end]},{clicks:0,impressions:0,keys:[args.start]}]});
    }
    const part={...row,impressions:3,keys:[dim==='page'?'https://www.'+channel+'.com/abc':'あいう']};
    return result({rows:[part,part]});
  }});
  assert.deepEqual(data.reports.map(r=>r.channel),channels);
  assert.equal(calls.length,16);assert.deepEqual(data.issues,[]);
  assert.equal(data.format,'workposts-metrics-1');
  assert.ok(!JSON.stringify(data).includes(token));
  assert.deepEqual(data.reports[0],{source:'gsc',channel:'instagram',account:'@test-instagram',property:ig.siteUrl,start:args.start,end:args.end,type:'web',metrics:{clicks:0,impressions:4,position:2.5},queries:[{key:'あいう',clicks:0,impressions:3,position:2.5}],pages:[{key:'https://www.instagram.com/abc',clicks:0,impressions:3,position:2.5}],
    daily:[{date:args.start,clicks:0,impressions:0},{date:args.end,clicks:0,impressions:4,position:2.5}]});
});
test('Missing, duplicate or mismatched date data never removes the period total',async()=>{
  const item={...row,keys:[args.start]};
  for(const series of [[],[item,item],[{...item,keys:['2026-11-29']}],[{...item,clicks:null}],null]){
    const r=await collectGsc({...args,fetcher:async(url,opt)=>{
      if(url===base)return result({siteEntry:[property('x')]});
      const dimension=JSON.parse(opt.body).dimensions?.[0];
      if(dimension==='date')return series?result({rows:series}):result({error:token},403);
      return result({rows:dimension?[]:[row]});
    }});
    assert.equal(r.reports.length,1);
    assert.deepEqual(r.reports[0].metrics,{clicks:0,impressions:4,position:2.5});
    assert.equal(r.reports[0].daily,undefined);
    assert.equal(r.issues.length,series?.length===0?0:1);
    assert.ok(!JSON.stringify(r).includes(token));
  }
});
test('Separate Discover and Google News, no query or position, keeps partial reports on detail failure',async()=>{
  const yt=property('youtube');delete yt.platformProperty.handle;
  const r=await collectGsc({...args,property:yt.siteUrl,all:true,fetcher:async(url,opt)=>{
    if(url===base)return result({siteEntry:[property('x'),yt]});
    const q=JSON.parse(opt.body);
    if(q.type==='web')return result({rows:[]});
    if(q.dimensions?.[0]==='query')throw new Error('unexpected');
    if(q.dimensions?.[0]==='date')return result({rows:[{...row,keys:[args.end]}]});
    if(q.type==='discover'&&q.dimensions)return result({error:token},403);
    return result({rows:q.dimensions?[{...row,keys:['https://example.org/skip']}]:[row]});
  }});
  assert.deepEqual(r.reports.map(t=>t.type),['discover','googleNews']);
  assert.equal(r.reports[0].account,'youtube.com/user/ABC');
  assert.equal(r.issues.length,2);assert.equal(r.reports[1].pages,undefined);
  for(const t of r.reports){
    assert.deepEqual(t.metrics,{clicks:0,impressions:4});
    assert.deepEqual(t.daily,[{date:args.end,clicks:0,impressions:4}]);
  }
  assert.ok(!JSON.stringify(r).includes(token));
});
test('No invented zeros on malformed results or absent data, no token in errors',async()=>{
  for(const rows of [[],[{clicks:null,impressions:12}],[{clicks:0}],[{clicks:-1,impressions:1}]]){
    const r=await collectGsc({...args,fetcher:async url=>url===base?result({siteEntry:[property('x')]}):result({rows})});
    assert.equal(r.reports.length,0);assert.ok(r.issues.length);
  }
  await assert.rejects(collectGsc({...args,fetcher:async()=>result({error:token},401)}),e=>!e.message.includes(token));
});
test('CLI validates arguments before network, never overwrites existing output and creates no file when empty',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gsc-offline-'));t.after(()=>rm(dir,{force:true,recursive:true}));
  const path=join(dir,'out.json'),opts=['--out',path],env={GSC_ACCESS_TOKEN:token};
  let requests=0;
  const empty=async()=>{requests++;return result({siteEntry:[]})};
  for(const invalid of [['--start','2026-01-01'],['--start','2026-02-30','--end','2026-03-31'],['--property','https://example.com/'],['--bad']])await assert.rejects(runGsc([...opts,...invalid],env,empty));
  assert.equal(requests,0);
  await runGsc(opts,env,empty);
  await assert.rejects(readFile(path),{code:'ENOENT'});
  const val=await runGsc(opts,env,async(url,o)=>url===base?result({siteEntry:[property('x')]}):result({rows:JSON.parse(o.body).dimensions?[]:[row]}));
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),val);
  await assert.rejects(runGsc(opts,env,empty));assert.equal(requests,1);
});

test('AI subtotals stay separate from overall counts, without rank or queries',async()=>{
  const {wpMergeReports}=await import('../src/report.mjs');
  const seen=new Set();
  const r=await collectGsc({...args,all:true,ai:true,fetcher:async(url,opt)=>{
    if(url===base)return result({siteEntry:[property('x')]});
    const body=JSON.parse(opt.body);
    if(body.scope){
      assert.equal(body.scope,'generativeAi');
      assert.notEqual(body.dimensions?.[0],'query');
      seen.add(body.type);
    }
    return result({rows:body.dimensions?[]:[row]});
  }});
  assert.deepEqual(r.issues,[]);
  assert.deepEqual([...seen],['web','webMultimodal','discover']);
  const rows=wpMergeReports([],r);
  assert.equal(rows.length,7);
  assert.ok(rows.filter(t=>t.type.endsWith('Ai')).every(t=>!('position' in t.metrics)&&!t.queries));
  assert.equal(wpMergeReports(rows,r).length,7);
});

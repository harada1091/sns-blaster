import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { capture } from '../capture.mjs';

const root = new URL('../',import.meta.url);
const file = name => fileURLToPath(new URL(name,root));
const json = name => JSON.parse(readFileSync(file('examples/'+name+'.json'),'utf8'));
const source = json('source');
const rpc = (id,method,params={}) => ({jsonrpc:'2.0',id,method,params});
const call = (id,name,args) => rpc(id,'tools/call',{name,arguments:args});
const hello = (protocolVersion='2025-11-25') => [
  rpc(1,'initialize',{protocolVersion,clientInfo:{name:'test',version:'1'},capabilities:{}}),
  rpc(undefined,'notifications/initialized')
];
const run = (messages,options=[]) => spawnSync(process.execPath,[file('mcp.mjs'),...options],{
  cwd:tmpdir(),encoding:'utf8',timeout:5000,
  input:messages.map(m=>typeof m==='string'?m:JSON.stringify(m)).join('\n')+'\n'
});
function exchange(messages,options) {
  const p = run(messages,options);
  assert.equal(p.status,0);
  assert.equal(p.stderr,'');
  const replies = p.stdout.trim().split('\n').map(line=>JSON.parse(line));
  for (const reply of replies) assert.equal(reply.jsonrpc,'2.0');
  return replies;
}
function tempDir(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()),'sns-blaster-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function tempJSON(t, data) {
  const path = join(tempDir(t),'test.json');
  writeFileSync(path,JSON.stringify(data));
  return path;
}

test('MCP stdio: candidate output matches the offline CLI from any working directory',()=>{
  const result = exchange([...hello(),rpc(2,'tools/list'),call('draft','suggest_posts',{source}),
    call(4,'report_summary',{}),call(5,'publish',{})]);
  assert.deepEqual(result.map(r=>r.id),[1,2,'draft',4,5]);
  assert.equal(result[0].result.protocolVersion,'2025-11-25');
  assert.deepEqual(result[1].result.tools.map(t=>t.name),['suggest_posts','list_themes']);
  const expected = capture(source,json('settings').settings);
  assert.ok(expected.drafts.length);
  assert.deepEqual(result[2].result.structuredContent,expected);
  assert.deepEqual(JSON.parse(result[2].result.content[0].text),expected);
  assert.equal(result[3].error.code,-32602);
  assert.equal(result[4].error.code,-32602);
});

test('MCP stdio: server/discover and requests with per-request protocol metadata',()=>{
  const meta = (version='2026-07-28') => ({
    'io.modelcontextprotocol/protocolVersion':version,
    'io.modelcontextprotocol/clientCapabilities':{}
  });
  const [discover,bad,reports] = exchange([
    rpc(1,'server/discover',{_meta:meta()}),
    rpc(2,'tools/list',{_meta:meta('2099-01-01')}),
    rpc(3,'tools/call',{_meta:meta(),name:'report_summary'})
  ],['--reports',file('examples/reports.json')]);
  assert.deepEqual(discover.result.supportedVersions,['2026-07-28']);
  assert.equal(bad.error.code,-32022);
  assert.deepEqual(bad.error.data.supported,discover.result.supportedVersions);
  assert.equal(reports.result.resultType,'complete');
  assert.ok(reports.result.structuredContent.groups.length);
  assert.equal(reports.result._meta['io.modelcontextprotocol/serverInfo'].name,'sns-blaster');
});

test('MCP stdio: missing consent, settings overrides, private input and path arguments stay out of results',()=>{
  const marker = 'private-example';
  const privateSource = {...source,input:{fact:'開発 '+marker+'@example.org'}};
  const inputs = [
    {source:{...privateSource,publicOK:'true'}}, {source:{...privateSource,publicOK:false}},
    {source,settings:marker}, {source:{...source,input:{fact:marker,path:marker}}},
    {source:{...source,input:{variants:{x:[marker]}}}}
  ];
  const [, ...responses] = exchange([...hello('2025-03-26'),
    ...inputs.map((args,i)=>call(i+2,'suggest_posts',args)),call(12,'report_summary',{path:marker}),
    call(13,'suggest_posts',{source:privateSource})
  ],['--settings',file('examples/settings.json'),'--reports',file('examples/reports.json')]);
  assert.equal(JSON.stringify(responses).includes(marker),false);
  assert.deepEqual(responses.pop().result.structuredContent.drafts,[]);
  for (const r of responses) assert.equal(r.result.isError,true);
});

test('MCP stdio: summaries exclude identity and preserve zero, distinct sources and overlapping snapshots',t=>{
  const post = {source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',channel:'x',account:'@private-example',
    url:'https://x.com/private-example/status/123',start:'2026-01-01',end:'2026-01-05',metrics:{likes:1}};
  const web = {source:'gsc',type:'web',channel:'x',account:post.account,property:'csv:private-example',
    start:post.start,end:post.end,metrics:{clicks:1,impressions:100},
    queries:[{key:'private-example',clicks:1,impressions:100}]};
  const path = tempJSON(t,{format:'workposts-metrics-1',reports:[
    post,{...post,metrics:{likes:0,views:2}},{...post,end:'2026-01-07',metrics:{likes:7}},web
  ]});
  const [,list,summary] = exchange([...hello(),rpc(2,'tools/list'),call(3,'report_summary',{})],['--reports',path]);
  assert.deepEqual(list.result.tools.map(t=>t.name),['suggest_posts','list_themes','report_summary']);
  assert.doesNotMatch(JSON.stringify(summary),/private-example|https:|queries|account/);
  const [native,gsc] = summary.result.structuredContent.groups;
  assert.equal(native.snapshots,2);
  assert.equal(native.metrics,undefined);
  assert.deepEqual(native.observations.map(o=>[o.windowDays,o.metrics]),[[5,{likes:{count:1,min:0,max:0},views:{count:1,min:2,max:2}}],[7,{likes:{count:1,min:7,max:7}}]]);
  assert.notEqual(native.observations[0].period,native.observations[1].period);
  assert.equal(native.saveComparisons,undefined);
  assert.equal(gsc.source,'gsc');
  assert.equal(gsc.type,'web');
  assert.equal(gsc.saveComparisons,undefined);
});

test('MCP stdio: save rates use comparable latest posts without disclosing identities',t=>{
  const post = (id,metrics,extra={}) => ({
    source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',channel:'x',account:'@private-example',
    url:'https://x.com/private-example/status/'+id,start:'2026-01-01',end:'2026-01-07',
    metrics,...extra
  });
  const reports = [
    post(1,{impressions:100,saves:88,likes:0},{start:'2025-12-25',end:'2025-12-31'}),
    post(1,{impressions:100,saves:0,likes:0}),
    post(2,{impressions:300,saves:12,likes:1},{start:'2026-01-02',end:'2026-01-08'}),
    post(3,{impressions:100,saves:1}),
    post(4,{impressions:100,saves:20}),
    post(4,{impressions:200},{end:'2026-01-08'}),
    post(5,{impressions:0,views:100,saves:8}),
    post(6,{views:200,saves:10}),post(7,{views:100,saves:5}),
    post(8,{impressions:200,saves:50},{end:'2026-01-03'}),
    post(9,{impressions:200,saves:50},{account:'@private-other'}),
    post(10,{impressions:200,saves:50},{account:''}),post(11,{impressions:100,saves:10},{account:''}),
    post(12,{impressions:200,saves:50},{channel:'instagram',url:'https://instagram.com/p/private-example/'})
  ];
  const path = tempJSON(t,{format:'workposts-metrics-1',reports});
  const [,summary] = exchange([...hello(),call(2,'report_summary',{})],['--reports',path]);
  assert.doesNotMatch(JSON.stringify(summary),/private-|https:|account|status\/|2026-/);
  const [x,ig] = summary.result.structuredContent.groups;
  assert.equal(x.snapshots,13);
  assert.deepEqual(x.saveComparisons,[
    {subject:'S1',period:'P2',periodKind:'period',origin:'csv',coverage:'reported',basis:'impressions',windowDays:7,posts:3,medianExposure:100,medianSaveRatePct:1,validLikes:1,moreSaved:0},
    {subject:'S1',period:'P2',periodKind:'period',origin:'csv',coverage:'reported',basis:'views',windowDays:7,posts:2,medianExposure:150,medianSaveRatePct:5}
  ]);
  assert.equal(ig.saveComparisons,undefined);
});

test('MCP stdio: save comparisons are bounded per channel and prefer the largest samples',t=>{
  const reports = Array.from({length:45},(_,i)=>({
    source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',channel:'x',account:'@private-'+Math.min(21,Math.floor(i/2)),
    url:'https://x.com/example/status/'+i,start:'2026-01-01',end:'2026-01-01',
    metrics:{impressions:100,saves:1,likes:1}
  }));
  const path = tempJSON(t,{format:'workposts-metrics-1',reports});
  const [,summary] = exchange([...hello(),call(2,'report_summary',{})],['--reports',path]);
  const [group] = summary.result.structuredContent.groups;
  assert.equal(group.saveComparisons.length,20);
  assert.equal(group.omittedSaveComparisons,2);
  assert.equal(group.saveComparisons[0].posts,3);
  assert.equal(group.saveComparisons[0].moreSaved,0);
  assert.doesNotMatch(JSON.stringify(summary),/private-|https:|account/);
});

test('MCP stdio: invalid config exits quietly before serving any tools',t=>{
  const bad = tempJSON(t,{format:'private-example'});
  for (const options of [['--reports',bad],['--settings',bad],['--reports'],['--out',bad]]) {
    const p = run(hello(),options);
    assert.equal(p.status,1);
    assert.equal(p.stdout,'');
    assert.ok(!p.stderr.includes(bad) && !p.stderr.includes('private-example'));
  }
});

test('MCP stdio: bad frames are discarded individually and notifications never produce replies',()=>{
  const replies = exchange([rpc(0,'tools/list'),...hello('2099-01-01'),rpc(undefined,'notifications/cancelled'),
    'broken-private-example','a'.repeat(2*1024*1024+1),rpc(2,'unknown'),rpc(3,'ping')]);
  assert.deepEqual(replies.map(r=>r.id),[0,1,null,null,2,3]);
  assert.equal(replies[0].error.code,-32600);
  assert.equal(replies[1].result.protocolVersion,'2025-11-25');
  assert.equal(replies[2].error.code,-32700);
  assert.equal(replies[3].error.code,-32600);
  assert.equal(replies[4].error.code,-32601);
  assert.deepEqual(replies[5].result,{});
  assert.doesNotMatch(JSON.stringify(replies),/private-example/);
});

test('MCP stdio: expose only the writing guide for active themes',t=>{
  const config = json('settings');
  config.settings.accounts.x = '@hidden';
  config.settings.voice = '短く';
  config.settings.blocked = ['hidden-marker'];
  config.settings.themes[0].brief = 'hidden-marker';
  config.settings.themes[0].exclude = ['hidden-exclusion'];
  config.settings.themes[1].enabled = false;
  config.settings.themes[1].name = 'hidden-theme';
  const [,res] = exchange([...hello(),call(2,'list_themes',{})],['--settings',tempJSON(t,config)]);
  const guide = res.result.structuredContent;
  assert.equal(guide.voice,'短く');
  assert.equal(guide.themes[0].brief,'');
  assert.ok(guide.themes.some(t=>t.id===config.settings.themes[0].id));
  assert.doesNotMatch(JSON.stringify(guide),/hidden|accounts|blocked|exclude|keywords/);
});

const delivery = call(2,'deliver_draft',{source});
const inboxArgs = dir => ['--inbox',dir];
const start = dir => spawn(process.execPath,[file('mcp.mjs'),...inboxArgs(dir)],{cwd:tmpdir()});
const lines = messages => messages.map(m=>JSON.stringify(m)).join('\n')+'\n';

test('MCP stdio: inbox opt-in, consent, destination and held input',t=>{
  const dir = tempDir(t);
  assert.equal(exchange([...hello(),delivery])[1].error.code,-32602);
  const [,list,denied,path,held] = exchange([...hello(),rpc(2,'tools/list'),
    call(3,'deliver_draft',{source:{...source,publicOK:false}}),
    call(4,'deliver_draft',{source,path:dir}),
    call(5,'deliver_draft',{source:{...source,input:{fact:'開発 test@example.org'}}})
  ],inboxArgs(dir));
  assert.equal(list.result.tools.find(t=>t.name==='deliver_draft').annotations.readOnlyHint,false);
  for (const reply of [denied,path]) {
    assert.equal(reply.result.isError,true);
    assert.deepEqual(reply.result.structuredContent,{status:'failed',count:0});
  }
  assert.deepEqual(held.result.structuredContent,{status:'held',count:0});
  assert.deepEqual(readdirSync(dir),[]);
  for (const wrong of ['relative',join(dir,'missing'),file('examples/source.json')]) {
    assert.equal(run(hello(),inboxArgs(wrong)).status,1);
  }
  mkdirSync(join(dir,'.git'));
  assert.equal(run(hello(),inboxArgs(dir)).status,1);
  mkdirSync(join(dir,'nested'),{mode:0o700});
  assert.equal(run(hello(),inboxArgs(join(dir,'nested'))).status,1);
});

test('MCP stdio: concurrent delivery installs one complete file, never overwrites',async t=>{
  const dir = tempDir(t);
  const doc = capture(source,json('settings').settings);
  const bytes = Buffer.from(JSON.stringify(doc));
  const filename = 'workposts-draft-'+createHash('sha256').update(bytes).digest('hex')+'.json';
  const statuses = await Promise.all([1,2].map(async () => {
    const child = start(dir);
    const closed = once(child,'close');
    let stdout = '';
    child.stdout.on('data',buf=>{stdout+=buf});
    child.stdin.end(lines([...hello(),delivery]));
    assert.equal((await closed)[0],0);
    const reply = JSON.parse(stdout.trim().split('\n').at(-1)).result;
    const result = reply.structuredContent;
    assert.deepEqual(result,{status:result.status,count:doc.drafts.length});
    assert.deepEqual(reply.content,[{type:'text',text:JSON.stringify(result)}]);
    return result.status;
  }));
  assert.deepEqual(statuses.sort(),['duplicate','saved']);
  assert.deepEqual(readdirSync(dir),[filename]);
  const path = join(dir,filename);
  assert.ok(readFileSync(path).equals(bytes));
  if (process.getuid) assert.equal(statSync(path).mode & 0o077,0);
  writeFileSync(path,'keep me');
  assert.equal(exchange([...hello(),delivery],inboxArgs(dir))[1].result.isError,true);
  assert.equal(readFileSync(path,'utf8'),'keep me');
  if (process.platform !== 'win32') {
    rmSync(path);
    symlinkSync(tempJSON(t,doc),path);
    assert.equal(exchange([...hello(),delivery],inboxArgs(dir))[1].result.isError,true);
  }
});

test('MCP stdio: replacing an inbox cannot redirect a running server',
  {skip:process.platform==='win32',timeout:8000},async t=>{
    const parent = tempDir(t), dir = join(parent,'inbox'), other = tempDir(t);
    mkdirSync(dir,{mode:0o700});
    const child = start(dir);
    t.after(()=>child.kill());
    const closed = once(child,'close');
    child.stdin.write(lines(hello()));
    await once(child.stdout,'data');
    renameSync(dir,join(parent,'original'));
    symlinkSync(other,dir);
    const response = once(child.stdout,'data');
    child.stdin.end(lines([delivery]));
    assert.equal(JSON.parse((await response)[0]).result.isError,true);
    assert.equal((await closed)[0],0);
    assert.deepEqual(readdirSync(other),[]);
    assert.deepEqual(readdirSync(join(parent,'original')),[]);
    assert.equal(run(hello(),inboxArgs(dir)).status,1);
  });

test('MCP: aliases separate named and anonymous posts, matching durations do not collapse distinct calendar windows',t=>{
 const row=(i,who,start,end,likes)=>({source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',channel:'x',account:who,url:'https://x.com/demo/status/'+i,start,end,metrics:{likes}});
 const d='2026-12-01',e='2026-12-02',h='2026-12-03';const reports=[row(1,'@one',d,e,0),row(2,'@two',d,e,80),row(3,'@one',e,h,7),row(4,'',d,e,3),row(5,'',d,e,9)];
 const path=tempJSON(t,{format:'workposts-metrics-1',reports});const [,r]=exchange([...hello(),call(2,'report_summary',{})],['--reports',path]);
 const group=r.result.structuredContent.groups[0];assert.equal(group.metrics,undefined);assert.equal(group.observations.length,5);
 assert.deepEqual(group.observations.map(x=>x.metrics.likes.min),[0,80,7,3,9]);assert.equal(new Set(group.observations.map(x=>x.subject)).size,4);assert.equal(new Set(group.observations.map(x=>x.period)).size,2);
 assert.doesNotMatch(JSON.stringify(group),/@one|@two|https:|2026-/);
});

test('MCP stdio: 重複版は最後の実測で置換し、未取得と実測ゼロを区別、単独率に中央値を出さない',t=>{
 const row=(i,metrics,extra={})=>({source:'native',type:'post',channel:'x',account:'@qa',url:'https://x.com/qa/status/'+i,start:'2026-02-01',end:'2026-02-07',periodKind:'period',origin:'csv',coverage:'reported',metrics,...extra});
 const reports=[row(1,{impressions:100,saves:99}),row(1,{impressions:80,saves:0,likes:0}),row(2,{impressions:100,saves:null,likes:''}),row(3,{impressions:100,saves:''}),row(4,{impressions:0,views:100,saves:4}),row(5,{impressions:50,saves:10},{start:'2026-02-02',end:'2026-02-08'}),row(6,{impressions:200,saves:2},{account:''})];
 const path=tempJSON(t,{format:'workposts-metrics-1',reports});
 const [,reply]=exchange([...hello(),call(2,'report_summary',{})],['--reports',path]);
 const [g]=reply.result.structuredContent.groups;
 assert.equal(g.snapshots,6);
 assert.equal(g.saveComparisons,undefined);
 assert.deepEqual(g.saveComparisonInsufficient.map(({posts,exposure,saves,saveRatePct,likes})=>[posts,exposure,saves,saveRatePct,likes]),[[1,80,0,0,0],[1,50,10,20,undefined],[1,200,2,1,undefined]]);
 assert.doesNotMatch(JSON.stringify(g.saveComparisonInsufficient),/median|https:|@qa|2026-/);
 assert.equal(g.observations[0].metrics.saves.count,2);
 assert.equal(g.observations[0].metrics.saves.min,0);
});

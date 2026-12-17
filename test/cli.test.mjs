import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {plan,execute,openLedger,receipts} from '../cli.mjs';

const env={FB_PAGE_ID:'17', FB_PAGE_TOKEN:'MOCK_ONLY', THREADS_USER_ID:'35', THREADS_TOKEN:'MOCK_ONLY'};
const post={group:randomUUID(), id:randomUUID(), channel:'facebook',state:'ready',
  text:'公開できる下書き。\n', imageUrl:null,alt:'',dueAt:''};
const wrap=(...posts)=>({format:'workposts-1',posts});
const success={state:'published',providerId:'257',url:'https://example.org/257'};
function setup(t,posts=[post], adapter={}) {
  let count=0;
  const db=openLedger();
  t.after(()=>db.close());
  const handlers={meta:{publish:async()=>{count++;return success;},...adapter}};
  const batch=plan(wrap(...posts),env,handlers);
  const run=opts=>execute(db,batch,env,{approve:batch.code,...opts});
  return {db,handlers,batch,run,count:()=>count};
}
test('予約ファイルと宛先に紐づく承認が必須',async t=>{
  const {batch,handlers,run,count,db}=setup(t);
  const changed=plan(wrap({...post,text:'別の文章'}),env,handlers);
  const later=plan(wrap({...post,dueAt:'2027-01-01T09:00:00+09:00'}),env,handlers);
  const destination=plan(wrap(post),{...env,FB_PAGE_ID:'90'},handlers);
  assert.equal(count(),0);
  for (const approve of [undefined,changed.code,later.code,destination.code]) {
    await assert.rejects(run({approve}),/送信は行いません/);
  }
  assert.equal(count(),0);
  assert.deepEqual(receipts(db,batch).receipts,[]);
});
test('不正な形式、機密、予約日時、重複ID、元投稿のない転載は中止',()=>{
  const invalid=[{channel:'toString'},{id:'abc'},{state:'draft'},{text:'test@example.org'},
    {text:'\x1b[31m'},{imageUrl:'https://example.org/test?sig=private'},
    {dueAt:'2028-04-31T12:00:00Z'},{dueAt:'2027-01-01T11:00'},{channel:'instagram'},{channel:'substack'}];
  for (const bad of invalid) assert.throws(()=>plan(wrap({...post,...bad}),env,{}));
  assert.throws(()=>plan(wrap(post,post),env,{}));
  assert.throws(()=>plan(wrap(post,{...post,id:randomUUID(),channel:'substack',sources:[post.id]}),env,{}));
});
test('公開版では追加アダプタなしの媒体は手動のまま',async t=>{
  const {run,count}=setup(t,[post,{...post,id:randomUUID(),channel:'x'}]);
  const result=await run();
  assert.equal(result.format,'workposts-receipts-1');
  assert.equal(count(),1);
  assert.deepEqual(result.receipts,[{id:post.id,group:post.group,channel:'facebook',text:post.text,
    imageUrl:null,alt:'',state:'published',url:success.url}]);
});
test('予約時刻に一度だけ送信。履歴の上書き不可',async t=>{
  let stamp=Date.parse('2027-01-01T00:00:00Z');
  const waits=[];
  const {run,count,handlers,db}=setup(t,[{...post,dueAt:'2027-01-01T09:01:01+09:00'}]);
  const clock={now:()=>stamp,wait:async ms=>{assert.equal(count(),0);waits.push(ms);stamp+=ms;}};
  const result=await run(clock);
  assert.deepEqual(waits,[60000,1000]);
  assert.deepEqual(await run(clock),result);
  assert.equal(count(),1);
  assert.throws(()=>receipts(db,plan(wrap(post),env,handlers)),/一致/);
});
test('プロセスが重なっても送信権は1件',async t=>{
  const {run,count}=setup(t);
  await Promise.all([run(),run(),run()]);
  assert.equal(count(),1);
});
test('例外や不明状態、失敗状態を再送しない',async t=>{
  let calls=0;
  const {run}=setup(t,[post,{...post,id:randomUUID(),channel:'threads'}],{
    publish:async c=>{calls++;if (c==='threads') throw Error('private token');return {state:'failed'};}
  });
  const result=await run();
  assert.deepEqual(result.receipts.map(r=>r.state),['failed','unknown']);
  assert.deepEqual(result,await run());
  assert.equal(calls,2);
  assert.ok(!JSON.stringify(result).includes('private token'));
});
test('送信済みの照合時は再作成せず投稿IDを確認',async t=>{
  let n=0, q=0;
  const {run}=setup(t,[post],{
    publish:async()=>{n++;return {state:'scheduled',providerId:'257'};},
    check:async(c,p,id)=>{assert.equal(id,'257');q++;return q===1?{...success,providerId:'other'}:success;}
  });
  assert.equal((await run({check:true})).receipts.length,0);
  assert.equal((await run()).receipts[0].state,'scheduled');
  assert.equal((await run({check:true})).receipts[0].state,'unknown');
  assert.equal((await run({check:true})).receipts[0].state,'published');
  await run({check:true});
  assert.equal(n,1);
  assert.equal(q,2);
});
test('追加連携では元投稿ID付きの転載だけを送る',async t=>{
  const {db}=setup(t);
  const p={...post,channel:'substack',sources:[randomUUID()]};
  const config={BUFFER_TOKEN:'MOCK_ONLY',BUFFER_SUBSTACK_ID:'abc'};
  const batch=plan(wrap(p),config,{buffer:{publish:async(c,body)=>{
    assert.equal(c,'substack');
    assert.equal(body.text,p.text);
    return success;
  }}});
  const result=await execute(db,batch,config,{approve:batch.code});
  assert.equal(result.receipts[0].state,'published');
});
test('CLIのplanは送信せず、draftは--aiを明示しない限り外部接続しない', t=>{
  const dir=mkdtempSync(join(tmpdir(),'workposts-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../cli.mjs',import.meta.url));
  const start=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',
    env:{...env,HOME:dir,USERPROFILE:dir,SystemRoot:process.env.SystemRoot}});
  writeFileSync(join(dir,'queue.json'),JSON.stringify(wrap(post)));
  writeFileSync(join(dir,'input.json'),JSON.stringify({fact:'テスト中',quote:'あと少し',useAI:true}));
  const preview=start('plan','queue.json');
  assert.equal(preview.status,0);
  assert.match(preview.stdout,/承認コード/);
  assert.doesNotMatch(preview.stdout,/MOCK_ONLY/);
  assert.notEqual(start('run','queue.json','--approve','incorrect').status,0);
  const drafts=start('draft','input.json','--out','drafts.json');
  assert.equal(drafts.status,0);
  const data=JSON.parse(readFileSync(join(dir,'drafts.json')));
  assert.equal(data.format,'workposts-drafts-1');
  assert.deepEqual(data.drafts.map(i=>i.text),['テスト中','あと少し']);
  assert.equal(start('receipts','queue.json').status,0);
});

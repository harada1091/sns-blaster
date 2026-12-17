import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkAccounts } from '../accounts.mjs';

const meta = {
  FB_PAGE_ID:'100',FB_PAGE_TOKEN:'FACEBOOK_MOCK',
  IG_USER_ID:'200',IG_TOKEN:'INSTAGRAM_MOCK',
  THREADS_USER_ID:'300',THREADS_TOKEN:'THREADS_MOCK'
};
const extras = {BUFFER_LINKEDIN_ID:'ch-li',BUFFER_X_ID:'ch-x',BUFFER_SUBSTACK_ID:'ch-sub',BUFFER_TOKEN:'BUFFER_MOCK'};
const rows = data=>Object.fromEntries(data.accounts.map(a=>[a.channel,a]));
const ok = data=>({ok:true,json:async()=>data});
const replies = {
  'graph.facebook.com':{id:'100',name:'架空のページ',is_published:true},
  'graph.instagram.com':{id:'999',user_id:'200',account_type:'Media_Creator',username:'ig_demo'},
  'graph.threads.com':{id:'300',username:'threads_demo'}
};

test('未設定の6媒体は外部問い合わせなし',async()=>{
  let n=0;
  const a = await checkAccounts({}, {fetcher:async()=>n++});
  assert.equal(n,0);
  assert.equal(a.accounts.length,6);
  assert.equal(a.format,'workposts-accounts-1');
  assert.equal(new Date(a.checkedAt).toISOString(),a.checkedAt);
  assert.ok(a.accounts.every(row=>row.state==='missing'&&!row.accountId&&!row.label));
});

test('本人のMetaトークンで /me を取得し、IDと媒体別の種別を照合',async()=>{
  const requests=[];
  const a=await checkAccounts(meta,{fetcher:async(url,init)=>{
    requests.push({url:new URL(url),init});
    return ok(replies[new URL(url).hostname]);
  }});
  assert.equal(requests.length,3);
  for (const {url,init} of requests){
    assert.equal(url.protocol,'https:');
    assert.ok(url.pathname.endsWith('/me'));
    assert.deepEqual([...url.searchParams.keys()],['fields']);
    assert.equal(init.method,'GET');
    assert.equal(init.redirect,'error');
    assert.equal(init.body,undefined);
    assert.ok(init.headers.Authorization.startsWith('Bearer '));
  }
  const r=rows(a);
  assert.equal(r.facebook.label,'架空のページ');
  assert.equal(r.instagram.label,'@ig_demo');
  assert.equal(r.instagram.accountId,'200');
  assert.equal(r.threads.label,'@threads_demo');
  assert.equal(a.accounts.filter(a=>a.state==='verified').length,3);
});
test('公開前のページ、非プロアカウント、アカウント違い、非公開の応答を除外',async()=>{
  for(const patch of [{is_published:false},{is_private:true},{id:'999',user_id:'999'},{error:{message:'oops'}}]){
    const a=await checkAccounts(meta,{fetcher:async url=>ok({...replies[new URL(url).hostname],...patch})});
    for(const row of a.accounts.filter(row=>row.provider==='meta')){
      assert.equal(row.state,'error');assert.equal(row.accountId,'');assert.equal(row.label,'');
    }
  }
  const a=await checkAccounts(meta,{fetcher:async url=>ok({...replies[new URL(url).hostname],account_type:'PERSONAL'})});
  assert.equal(rows(a).instagram.state,'error');
  assert.equal(rows(a).facebook.state,'verified');
});

test('配布版は任意アダプタのキーがあっても該当先へ接続しない',async()=>{
  let n=0;
  const a=await checkAccounts(extras,{bufferAvailable:false,fetcher:async()=>n++});
  assert.equal(n,0);assert.ok(a.accounts.every(row=>row.state==='missing'));
});
test('任意アダプタはチャンネルの読み取り専用クエリだけを使い、媒体名とIDを照合',async()=>{
  const service = {'ch-x':'twitter','ch-li':'linkedin','ch-sub':'substack'};
  const calls=[];
  const a=await checkAccounts(extras,{bufferAvailable:true,fetcher:async(url,init)=>{
    const {query,variables:{input:{id}}}=JSON.parse(init.body);calls.push({url,init,id,query});
    return ok({data:{channel:{id,service:service[id],name:'sample_'+service[id],isDisconnected:false,isLocked:false}}});
  }});
  assert.equal(calls.length,3);
  for(const {url,init,id,query} of calls){
    assert.equal(url,'https://api.buffer.com');assert.equal(init.method,'POST');
    assert.equal(init.redirect,'error');assert.ok(service[id]);assert.match(query,/^query /);
    assert.doesNotMatch(query,/mutation|createPost/i);
  }
  assert.equal(rows(a).x.label,'sample_twitter');
  assert.equal(a.accounts.filter(row=>row.state==='verified').length,3);
  for(const patch of [{isDisconnected:true},{isLocked:true},{id:'other'},{service:'tiktok'}]){
    const bad=await checkAccounts(extras,{bufferAvailable:true,fetcher:async(_,init)=>{
      const id=JSON.parse(init.body).variables.input.id;
      return ok({data:{channel:{id,service:service[id],name:'demo',isDisconnected:false,isLocked:false,...patch}}});
    }});
    assert.ok(bad.accounts.every(row=>row.state!=='verified'));
  }
});
test('応答エラー、別媒体のキーを含む表示名、無効な設定が出力に残らない',async()=>{
  const mixed={...meta,...extras,OPENAI_API_KEY:'AI_MOCK_KEY'};
  const a=await checkAccounts(mixed,{bufferAvailable:true,fetcher:async url=>{
    const host=new URL(url).hostname;
    if (host==='graph.facebook.com') return ok({...replies[host],name:'x'+extras.BUFFER_TOKEN});
    if (host==='graph.instagram.com') return ok({...replies[host],username:meta.IG_TOKEN});
    if (host==='graph.threads.com') return ok({...replies[host],username:mixed.OPENAI_API_KEY});
    throw new Error(extras.BUFFER_TOKEN);
  }});
  assert.ok(a.accounts.every(row=>row.state==='error'));
  assert.doesNotMatch(JSON.stringify(a),/MOCK/);
  const b=await checkAccounts({FB_PAGE_ID:'10',FB_PAGE_TOKEN:meta.FB_PAGE_TOKEN,META_VERSION:'https://example.org/'},
    {fetcher:async()=>{throw new Error()}});
  assert.equal(rows(b).facebook.state,'error');
});
test('CLIが設定なしのJSONを安全に保存し、同名ファイルは上書きしない', t=>{
  const dir=mkdtempSync(join(tmpdir(),'workposts-acct-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'accounts.json');
  const cmd=()=>spawnSync(process.execPath,[fileURLToPath(new URL('../accounts.mjs',import.meta.url)),'--out',path],
    {env:{},encoding:'utf8'});
  assert.equal(cmd().status,0);
  const s=readFileSync(path,'utf8');
  assert.equal(JSON.parse(s).accounts.length,6);
  assert.equal(cmd().status,1);assert.equal(readFileSync(path,'utf8'),s);
});

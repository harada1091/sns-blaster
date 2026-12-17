// Optional Node.js 24 command line companion. The HTML app also works without it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { assertShareable, draftPosts } from './src/editor.mjs';
import { publishMeta, checkMeta } from './src/meta.mjs';

const HELP = `node cli.mjs plan queue.json
node cli.mjs run queue.json --approve CODE
node cli.mjs check queue.json
node cli.mjs receipts queue.json [--out result.json]
node cli.mjs draft input.json [--ai] [--out drafts.json]`;
const routes = {
  facebook: ['FB_PAGE_ID', 'FB_PAGE_TOKEN'],
  instagram: ['IG_USER_ID','IG_TOKEN'],
  threads: ['THREADS_USER_ID','THREADS_TOKEN'],
  x: ['BUFFER_X_ID','BUFFER_TOKEN'],
  linkedin: ['BUFFER_LINKEDIN_ID','BUFFER_TOKEN'],
  substack: ['BUFFER_SUBSTACK_ID','BUFFER_TOKEN']
};
const states = ['published','scheduled','failed','unknown'];
const uuid = s => typeof s === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s);
const hash = o => createHash('sha256').update(JSON.stringify(o)).digest('hex');
class PublicError extends Error {}
function requireThat(ok, message) { if (!ok) throw new PublicError(message); }
function read(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/,''));
  } catch { throw new PublicError('UTF-8 の JSON ファイルを指定してください。'); }
}
function emit(data, path) {
  const text = JSON.stringify(data, null, 2)+'\n';
  if (!path) return process.stdout.write(text);
  try { writeFileSync(path, text, {flag:'wx',mode:0o600}); }
  catch { throw new PublicError('出力に失敗しました。新しい保存先を指定してください。'); }
}
function validImage(image) {
  try {
    const u = new URL(image);
    return typeof image === 'string' && /^https:\/\//.test(image) && !u.username && !u.password &&
      !u.port && !u.hash && !u.search && !/[\s\\]/.test(image);
  } catch { return false; }
}
function timestamp(value) {
  if (value === '') return 0;
  const parts = typeof value === 'string' && value.match(/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/);
  requireThat(parts && Number.isFinite(Date.parse(value)) &&
    new Date(parts[1]+'T00:00:00Z').toISOString().slice(0,10) === parts[1],
    '予約日時はタイムゾーンを含むISO形式にしてください。');
  return Date.parse(value);
}

// Canonical fields are also the complete set used for outbound delivery.
function normalize(p) {
  requireThat(p?.state === 'ready' && uuid(p.id) && uuid(p.group) &&
    typeof p.channel === 'string' && Object.hasOwn(routes,p.channel), '未承認か識別子が不正な投稿です。');
  const {id,group,channel,text,imageUrl,alt,dueAt} = p;
  requireThat(typeof text === 'string' && text.length <= 100000 && (text.trim() || imageUrl) &&
    typeof alt === 'string' && (!alt || imageUrl) && (imageUrl === null || validImage(imageUrl)) &&
    (channel !== 'instagram' || imageUrl), '本文、画像、代替テキストを確認してください。画像は公開用の固定HTTPS URLを指定します。');
  const sources = p.sources ?? [];
  requireThat(Array.isArray(sources) && sources.every(uuid) && (channel !== 'substack' ||
    (sources.length && !sources.includes(id))), '元の公開済み投稿を確認してから転載してください。');
  requireThat(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text+alt),
    '表示を変える制御文字を取り除いてください。');
  try { assertShareable(text,alt,imageUrl ?? ''); }
  catch { throw new PublicError('原稿に連絡先や機密情報らしき文字があります。内容を確認してください。'); }
  timestamp(dueAt);
  return {id,group,channel,text,imageUrl,alt,dueAt,sources};
}
export function plan(queue,env,{meta,buffer}) {
  requireThat(queue?.format === 'workposts-1' && Array.isArray(queue.posts) &&
    queue.posts.length && queue.posts.length <= 1000, '送信候補が1〜1000件の予約ファイルを指定してください。');
  const posts = queue.posts.map(normalize);
  const ids = new Set(posts.map(p=>p.id));
  requireThat(ids.size===posts.length && !posts.some(p=>p.sources.some(id=>ids.has(id))),
    'IDの重複、または今回の配信対象を元にした未公開の転載があります。');
  // Only queues from before account verification omit the ID on every row.
  const bound = queue.posts.some(p=>Object.hasOwn(p,'expectedAccountId'));
  const items = posts.map((p,index)=>{
    const [key,token] = routes[p.channel];
    const useBuffer = token==='BUFFER_TOKEN';
    const adapter = useBuffer ? buffer : meta;
    const account = env[key] ?? '';
    if (bound) {
      const expected = queue.posts[index].expectedAccountId;
      requireThat(typeof expected==='string' && !!expected.trim() && expected===account,
        '予約時に照合したアカウントIDと現在の設定が一致しません。投稿先を確認してください。');
    }
    const connected = !!adapter && typeof env[token]==='string' && !!env[token].trim() &&
      typeof account==='string' && (useBuffer ? /^[A-Za-z0-9_:-]{1,150}$/ : /^\d{1,40}$/).test(account);
    return {post:p, account:connected?account:null, adapter:connected?adapter:null, digest:hash(p)};
  });
  const code = hash(['workposts-v1',...items.map(i=>[i.digest,i.account])]).slice(0,16);
  return {items,code};
}
export function openLedger(path=':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS sent (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, account TEXT NOT NULL,
      state TEXT NOT NULL, provider TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT ''
    )`);
  return db;
}
function find(db,item) {
  const row = db.prepare('SELECT * FROM sent WHERE id=?').get(item.post.id);
  requireThat(!row || (row.digest===item.digest && (!item.account || row.account===item.account)),
    '送信履歴と原稿または宛先が一致しません。以前の送信結果を確認してください。');
  return row;
}
function save(db,p,result,previous) {
  // A malformed response cannot prove that a post is public.
  const provider=typeof result?.providerId==='string' ? result.providerId : previous?.provider ?? '';
  const state=states.includes(result?.state) && (provider || result.state==='failed') &&
    (!previous || previous.provider===provider) ? result.state : 'unknown';
  const url=state==='published' && typeof result?.url==='string' && result.url.startsWith('https://') ? result.url : '';
  db.prepare(`UPDATE sent SET state=?,provider=?,url=? WHERE id=? AND state IN ('scheduled','unknown')`)
    .run(state,previous?.provider || provider,url,p.id);
}
export function receipts(db, batch) {
  const rows=[];
  for (const item of batch.items) {
    const row=find(db,item);
    if (!row) continue;
    const {id,group,channel,text,imageUrl,alt}=item.post;
    rows.push({id,group,channel,text,imageUrl,alt,state:row.state,url:row.url});
  }
  return {format:'workposts-receipts-1',receipts:rows};
}

export async function execute(db,batch,env,{check=false,approve,now=Date.now,wait=sleep,log=()=>{}}={}) {
  requireThat(check || (batch.code===approve && !!approve),'送信は行いません。plan で本文と送信先を確認してください。');
  const work=batch.items.map(item=>({item,row:find(db,item)}))
    .filter(({item:i,row:r})=>i.adapter && (check ? r?.provider && ['scheduled','unknown'].includes(r.state) : !r))
    .sort((a,b)=>timestamp(a.item.post.dueAt)-timestamp(b.item.post.dueAt));
  for (const {item,row} of work) {
    const {post:p,adapter}=item;
    const payload={text:p.text,imageUrl:p.imageUrl,alt:p.alt};
    if (!check) {
      const due=timestamp(p.dueAt);
      if (due>now()) log(p.id+' '+p.channel+' 待機 '+p.dueAt);
      while (due>now()) await wait(Math.min(60000,due-now()));
      // Atomically claim BEFORE sending. Even a crash after the remote write
      // leaves an unknown receipt, never an automatically retryable record.
      const r=db.prepare("INSERT INTO sent(id,digest,account,state) VALUES(?,?,?,'unknown') ON CONFLICT(id) DO NOTHING")
        .run(p.id,item.digest,item.account);
      if (!r.changes) { find(db,item); continue; }
    }
    let result;
    try {
      result=check ? await adapter.check(p.channel,payload,row.provider,env)
                   : await adapter.publish(p.channel,payload,env);
    } catch { result={state:'unknown'}; }
    save(db,p,result,row);
    log(p.id+' '+p.channel+' '+find(db,item).state);
  }
  return receipts(db,batch);
}

async function adapters() {
  const handlers={meta:{publish:publishMeta,check:checkMeta}};
  // This optional adapter is intentionally separate from the portable build.
  const extra=new URL('./src/buffer.mjs',import.meta.url);
  if (existsSync(extra)) {
    const {publishBuffer,checkBuffer}=await import(extra);
    handlers.buffer={publish:publishBuffer,check:checkBuffer};
  }
  return handlers;
}
function show(batch) {
  for (const {post:p,account} of batch.items) {
    console.log('\n'+p.channel+'  '+(account?'ID '+account:'手動')+'  '+(p.dueAt||'今すぐ')+'  '+p.id);
    console.log(JSON.stringify(p.text));
    if (p.imageUrl) console.log(JSON.stringify([p.imageUrl,p.alt]));
    if (p.channel==='substack') console.log('公開済み元投稿 '+p.sources.join(', '));
  }
  const count=batch.items.filter(i=>i.account).length;
  console.log('\n自動対象 '+count+'件　手動 '+(batch.items.length-count)+'件');
  if (count) console.log('承認コード '+batch.code);
  console.log('送信なし。期限を過ぎた投稿は run で即時送信します。');
}
async function main([cmd,file,...args], env) {
  if (!cmd || cmd==='--help') return console.log(HELP);
  requireThat(file,HELP);
  let out;
  if (['draft','receipts'].includes(cmd) && args.at(-2)==='--out') {
    out=args.pop(); args.pop(); requireThat(out,HELP);
  }
  const input=read(file);
  if (cmd==='draft') {
    requireThat(!args.length || (args.length===1 && args[0]==='--ai'), HELP);
    try {
      const drafts=await draftPosts({...input,useAI:args[0]==='--ai'},env);
      return emit({format:'workposts-drafts-1',drafts},out);
    } catch(e) {
      if (e instanceof PublicError) throw e;
      throw new PublicError('下書きを作れませんでした。素材・連絡先・AI設定を確認してください。');
    }
  }
  requireThat(cmd==='run' ? args.length===2 && args[0]==='--approve' :
    ['plan','check','receipts'].includes(cmd) && !args.length, HELP);
  const batch=plan(input,env,await adapters());
  if (cmd==='plan') return show(batch);
  const dir=join(homedir(),'.workposts');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=openLedger(join(dir,'ledger.sqlite'));
  try {
    if (cmd==='receipts') return emit(receipts(db,batch),out);
    const report=await execute(db,batch,env,{check:cmd==='check',approve:args[1],log:console.error});
    emit(report);
  } finally { db.close(); }
}
if (import.meta.main) {
  process.umask(0o077);
  main(process.argv.slice(2),{...process.env}).catch(e=>{
    console.error(e instanceof PublicError ? e.message : '処理を停止しました。送信履歴・接続環境を確認してください。');
    process.exitCode=1;
  });
}

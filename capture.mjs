// Node.js 24 用。許可された作業記録から下書きだけを作る。ネットワーク接続なし。
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {validateWorkSettings,workRoute} from './src/routes.mjs';

const help = `node capture.mjs settings.json source.json [--out draft.json]
node capture.mjs settings.json --watch inbox --out drafts`;
const format = 'workposts-drafts-1';
const hash = text => createHash('sha256').update(text).digest('hex');
const stat = file => lstatSync(file,{throwIfNoEntry:false});
class CaptureError extends Error {}
function requireInput(ok,message=help) { if (!ok) throw new CaptureError(message); }

function read(file,kind) {
  try {
    const info=stat(file);
    if (!info?.isFile() || info.size>2*1024*1024) throw new Error();
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file));
    return JSON.parse(raw);
  } catch {
    throw new CaptureError(kind+'は2MB以内のUTF-8 JSONファイルで指定してください。');
  }
}
function settingsFrom(file) {
  const doc=read(file,'設定');
  requireInput(doc?.format==='workposts-settings-1','設定ファイルの形式が違います。');
  try { validateWorkSettings(doc.settings); }
  catch { throw new CaptureError('テーマとアカウントの設定を確認してください。'); }
  return doc.settings;
}
function permitted(source) {
  return source?.format==='workposts-source-1' && source.publicOK===true &&
    source.input!==null && typeof source.input==='object' && !Array.isArray(source.input);
}
export function capture(source,settings) {
  requireInput(permitted(source),'素材の形式と、本人が投稿案への利用を許可しているかを確認してください。');
  const {drafts}=workRoute(source.input,settings);
  return {format,drafts:drafts.map(({channel,...rest})=>({channels:[channel],...rest}))};
}
function save(file,doc) {
  const text=JSON.stringify(doc,null,2)+'\n';
  try {
    writeFileSync(file,text,{flag:'wx',mode:0o600});
    return true;
  } catch (err) {
    // 既に同じ内容なら正常な再実行。異なる既存ファイルは上書きしない。
    if (err.code==='EEXIST' && stat(file)?.isFile() && stat(file).size===Buffer.byteLength(text) &&
        readFileSync(file,'utf8')===text) return false;
    throw new CaptureError('書き出せませんでした。保存先とファイル名を確認してください。');
  }
}
function sourceId(input) {
  // JSONのキー順、入力ファイル名、外部の時刻スタンプに依存しない。
  const {fact='',quote='',source='',imageUrl=null,alt='',themeId='',common='',variants={}}=input;
  return hash(JSON.stringify([fact,quote,source,imageUrl,alt,themeId,common,
    Object.keys(variants).sort().map(key=>[key,variants[key]]),...(input.patterns?[Object.keys(input.patterns).sort().map(key=>[key,input.patterns[key]])]:[])]));
}

// 指定フォルダ直下だけ。設定、出力JSON、シンボリックリンク、サブフォルダを読まない。
export function createWatcher(config,folder,output) {
  requireInput(config && folder && output);
  const settingsPath=resolve(config);
  settingsFrom(settingsPath);
  requireInput(stat(folder)?.isDirectory(),'監視する専用フォルダを指定してください。');
  const inbox=realpathSync(folder);
  mkdirSync(output,{recursive:true,mode:0o700});
  requireInput(stat(output)?.isDirectory(),'下書きの保存用フォルダを指定してください。');
  const outbox=realpathSync(output), done=join(outbox,'.workposts-done');
  const reserved=realpathSync(settingsPath);
  let cache=new Map();
  return function scan() {
    const settings=settingsFrom(settingsPath), version=hash(JSON.stringify(settings));
    const next=new Map(), counts={written:0,held:0,duplicate:0,unreadable:0};
    for (const entry of readdirSync(inbox,{withFileTypes:true})) {
      if (!entry.isFile() || !/\.json$/i.test(entry.name) ||
          /^workposts-draft-[a-f0-9]{64}\.json$/i.test(entry.name)) continue;
      const path=join(inbox,entry.name);
      try {
        if (realpathSync(path)===reserved) continue;
        const info=stat(path);
        if (!info?.isFile()) continue;
        const key=[version,info.mtimeMs,info.ctimeMs,info.size,info.ino].join(':');
        if (cache.get(path)===key) { next.set(path,key); continue; }
        const source=read(path,'入力');
        if (permitted(source)) {
          const doc=capture(source,settings);
          if (!doc.drafts.length) counts.held++;
          else {
            const id=sourceId(source.input);
            mkdirSync(done,{recursive:true,mode:0o700});
            requireInput(stat(done)?.isDirectory());
            const marker=join(done,id+'.done');
            if (stat(marker)) counts.duplicate++;
            else {
              const file=join(outbox,'workposts-draft-'+id+'.json');
              if (save(file,doc)) counts.written++; else counts.duplicate++;
              try { writeFileSync(marker,'',{flag:'wx',mode:0o600}); }
              catch(err) { if(err.code!=='EEXIST') throw err; }
            }
          }
        } else if (source?.format==='workposts-source-1') counts.held++;
        next.set(path,key);
      } catch {
        // 書き込み途中の素材は次回再確認。ファイル名・本文・例外内容は出力しない。
        counts.unreadable++;
      }
    }
    cache=next;
    return counts;
  };
}

function main(args) {
  if (args.length===1 && args[0]==='--help') return console.log(help);
  const [config,source,third,fourth,fifth]=args;
  requireInput(config && source);
  if (source==='--watch') {
    requireInput(args.length===5 && fourth==='--out');
    const scan=createWatcher(config,third,fifth);
    console.error('指定フォルダの監視を開始しました。終了は Ctrl+C です。');
    let warning='';
    function tick() {
      try {
        const r=scan();
        if (r.written || r.held || r.duplicate)
          console.error('作成 '+r.written+'件　対象外 '+r.held+'件　処理済み '+r.duplicate+'件');
        const note=r.unreadable?'読み込めない素材か書き出せない下書きがあります。':'';
        if (note && note!==warning) console.error(note);
        warning=note;
      } catch {
        const note='設定またはフォルダの状態を確認してください。処理を保留しています。';
        if (note!==warning) console.error(note);
        warning=note;
      }
    }
    tick();
    setInterval(tick,3000);
    return;
  }
  requireInput(args.length===2 || (args.length===4 && third==='--out' && fourth));
  const doc=capture(read(source,'素材'),settingsFrom(config));
  if (!fourth) return process.stdout.write(JSON.stringify(doc,null,2)+'\n');
  if (!doc.drafts.length) return console.error('対象なし。下書きを保存しませんでした。');
  console.error(save(fourth,doc)?'下書きを保存しました。':'同じ下書きが保存済みです。');
}
if (import.meta.main) {
  try { main(process.argv.slice(2)); }
  catch (e) {
    console.error(e instanceof CaptureError ? e.message : '設定、素材、保存先を確認してください。');
    process.exitCode=1;
  }
}

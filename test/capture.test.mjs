import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {capture,createWatcher} from '../capture.mjs';

const settings={themes:[{id:'dev',name:'開発',keywords:['開発'],exclude:['社内'],brief:'',channels:['x','note'],
  mode:'per',formats:{x:'both'},enabled:true}],accounts:{x:'@example',note:'@creator'},voice:'',blocked:['非公開']};
const doc={format:'workposts-settings-1',settings};
const src={format:'workposts-source-1',publicOK:true,input:{fact:'開発中です。',quote:'ここかな。',source:'完成報告'}};
const cli=fileURLToPath(new URL('../capture.mjs',import.meta.url));
const put=(path,x)=>writeFileSync(path,JSON.stringify(x));
const get=path=>JSON.parse(readFileSync(path,'utf8'));
const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:5000});
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'workposts-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const config=join(dir,'settings.json'),input=join(dir,'source.json'),out=join(dir,'draft.json');
  put(config,doc);put(input,src);
  return {dir,config,input,out};
}

test('許可のある素材を日報と短文の下書きJSONにする',()=>{
  const result=capture(src,settings);
  assert.equal(result.format,'workposts-drafts-1');
  assert.deepEqual(result.drafts,[
    {channels:['x'],text:'開発中です。\nここかな。',imageUrl:null,alt:'',themeId:'dev',themeName:'開発',source:'完成報告',account:'@example'},
    {channels:['note'],text:'開発中です。',imageUrl:null,alt:'',themeId:'dev',themeName:'開発',source:'完成報告',account:'@creator'}
  ]);
});
test('明示許可の欠落、別の形式、文字列のtrueは不可。テーマ・機密条件を適用',()=>{
  for (const patch of [{publicOK:'true'},{publicOK:undefined},{publicOK:false},{format:'other'},{input:[]}])
    assert.throws(()=>capture({...src,...patch},settings));
  for (const fact of ['準備中','非公開の開発','社内開発','開発担当 test@example.org'])
    assert.deepEqual(capture({...src,input:{fact}},settings).drafts,[]);
});
test('単発処理は標準出力と新規ファイル保存に対応。既存の素材を上書きしない',t=>{
  const {config,input,out}=setup(t);
  const r=run(config,input);
  assert.equal(r.status,0);
  assert.deepEqual(JSON.parse(r.stdout),capture(src,settings));
  for(let i=0;i<2;i++)assert.equal(run(config,input,'--out',out).status,0);
  assert.deepEqual(get(out),capture(src,settings));
  assert.equal(run(config,input,'--out',input).status,1);
  assert.deepEqual(get(input),src);
});
test('対象外はファイルを作らず、無許可の素材から本文をログ出力しない',t=>{
  const {config,input,out,dir}=setup(t);
  for (const publicOK of [true,false]){
    put(input,{...src,publicOK,input:{fact:'開発の非公開情報'}});
    const result=run(config,input,'--out',out);
    assert.equal(result.status,publicOK?0:1);
    assert.ok(!(result.stderr+result.stdout).includes('非公開情報'));
    assert.equal(readdirSync(dir).length,2);
  }
});
test('同じディレクトリで監視しても、再起動・複製・JSONキー順違いで二重処理しない',t=>{
  const {dir,config}=setup(t);
  put(join(dir,'copy.json'),{...src,input:{source:src.input.source,quote:src.input.quote,fact:src.input.fact}});
  const scan=createWatcher(config,dir,dir);
  assert.deepEqual(scan(),{written:1,held:0,duplicate:1,unreadable:0});
  assert.equal(scan().written,0);
  const results=readdirSync(dir).filter(name=>name.startsWith('workposts-draft-'));
  assert.equal(results.length,1);
  const file=join(dir,results[0]);
  assert.deepEqual(get(file),capture(src,settings));
  rmSync(file);
  assert.equal(createWatcher(config,dir,dir)().duplicate,2);
});
test('未許可・テーマなしの出力はゼロ。設定の変更と書きかけのJSONを再確認',t=>{
  const {config,dir,input}=setup(t);
  const out=join(dir,'out');
  put(input,{...src,input:{fact:'制作中'}});
  put(join(dir,'private.json'),{...src,publicOK:false});
  put(join(dir,'ignored.txt'),src);
  put(join(dir,'ignored.json'),{format:'workposts-drafts-1',drafts:[]});
  mkdirSync(join(dir,'sub'));
  put(join(dir,'sub','nested.json'),src);
  const scan=createWatcher(config,dir,out);
  assert.deepEqual(scan(),{written:0,held:2,duplicate:0,unreadable:0});
  assert.deepEqual(readdirSync(out),[]);
  put(config,{...doc,settings:{...settings,themes:[{...settings.themes[0],keywords:['制作']}]}});
  assert.equal(scan().written,1);
  writeFileSync(input,'{');
  assert.equal(scan().unreadable,1);
  put(input,{...src,input:{fact:'制作済み'}});
  assert.equal(scan().written,1);
});
test('フォルダ指定なしで勝手に監視しない',t=>{
  const {config}=setup(t);
  assert.equal(run().status,1);
  assert.equal(run(config,'--watch').status,1);
  assert.throws(()=>createWatcher(config));
});

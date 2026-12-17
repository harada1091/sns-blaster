import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workRoute, validateWorkSettings} from '../src/routes.mjs';

const channels = ['facebook','linkedin','x','threads','instagram'];
const theme = {id:'dev',name:'開発',keywords:['ＡＩ開発','個人開発'],exclude:['準備中'],
  brief:'試したことから書く',channels:[...channels].reverse(),mode:'per',enabled:true};
const options = (themes=[theme]) => ({themes,accounts:{facebook:'社内広報',x:'@sample',substack:''},
  voice:'ふだんの話し言葉',blocked:['発表前','off record']});
const material = {fact:'ai開発の実験をしました。',quote:'ここ、毎回確認してた。\n見えてると楽だな。',source:'筆者のメモ',
  imageUrl:'https://example.org/preview/photo.jpg',alt:'画面の例'};
test('入力と設定を変更せず、媒体順を揃えて画像を全媒体に付ける',()=>{
  const settings=options();
  const before=structuredClone([settings,material]);
  const {drafts,held}=workRoute(material,settings);
  assert.deepEqual(held,[]);
  assert.deepEqual(drafts.map(d=>d.channel),channels);
  assert.deepEqual(drafts.map(d=>d.text),[material.fact,material.fact,material.quote,material.quote,material.quote]);
  assert.deepEqual(drafts.map(d=>d.account),['社内広報','','@sample','','']);
  for (const draft of drafts) {
    assert.equal(draft.imageUrl,material.imageUrl);
    assert.equal(draft.alt,material.alt);
    assert.equal(draft.themeId,'dev');
    assert.equal(draft.themeName,'開発');
    assert.equal(draft.source,material.source);
  }
  assert.deepEqual([settings,material],before);
});
test('同文は共用稿優先。指定がなければ記録と発言の原文を改行で区切る',()=>{
  const settings=options([{...theme,mode:'same'}]);
  const common='  見直してみた。\nこれでどうかな  ';
  for (const draft of workRoute({...material,common,variants:{facebook:'別原稿'}},settings).drafts)
    assert.equal(draft.text,common);
  assert.deepEqual(workRoute(material,settings).drafts.map(d=>d.text),channels.map(()=>material.fact+'\n'+material.quote));
});
test('媒体別の指定は該当先にだけ適用し、他の媒体に内容をコピーしない',()=>{
  const drafts=workRoute({...material,variants:{linkedin:'別の日報',x:'別の短文',instagram:'画像中心'}},options()).drafts;
  assert.deepEqual(drafts.map(d=>d.text),[material.fact,'別の日報','別の短文',material.quote,'画像中心']);
});
test('本人発言のない場合は短文を作らず、画像のない場合はInstagramを保留',()=>{
  const result=workRoute({fact:material.fact},options());
  assert.deepEqual(result.drafts.map(d=>d.channel),['facebook','linkedin']);
  assert.equal(result.held.length,2);
  assert.deepEqual(workRoute({...material,quote:''},options()).drafts.map(d=>d.channel),['facebook','linkedin','instagram']);
});
test('明示はキーワードより優先する。無効なテーマはフォールバックせず保留',()=>{
  const settings=options([theme,{...theme,id:'only',channels:['x'],keywords:[]},{...theme,id:'pause',enabled:false}]);
  for(const themeId of ['pause','unknown']) assert.equal(workRoute({...material,themeId},settings).drafts.length,0);
  assert.equal(workRoute({quote:'ひとこと'},settings).drafts.length,0);
  assert.equal(workRoute({themeId:'only',quote:'ひとこと'},settings).drafts[0].themeId,'only');
  assert.equal(workRoute({...material,themeId:'only'},settings).drafts.length,1);
  assert.equal(workRoute({...material,themeId:''},settings).drafts.length,5);
});
test('複数テーマで同文を束ね、別文や異なる媒体を残す',()=>{
  const settings=options([theme,{...theme,id:'2'},{...theme,id:'3',mode:'same',channels:['x']}]);
  const drafts=workRoute(material,settings).drafts;
  assert.equal(drafts.length,6);
  assert.deepEqual(drafts.filter(d=>d.channel==='x').map(d=>d.themeId),['dev','3']);
});
test('除外語は明示指定でも優先。テーマ単位では影響を限定',()=>{
  const settings=options([theme,{...theme,id:'public',exclude:[]}]);
  const excluded={...material,source:'画像は準備中'};
  assert.equal(workRoute({...excluded,themeId:'dev'},settings).drafts.length,0);
  assert.deepEqual(workRoute(excluded,settings).drafts.map(d=>d.themeId),channels.map(()=>'public'));
  for (const patch of [{quote:'ＯＦＦ record'},{source:'発表\u200b前'},
    {imageUrl:'https://example.org/%E7%99%BA%E8%A1%A8%E5%89%8D/image.jpg'},{variants:{threads:'発表前'}}]) {
    const result=workRoute({...material,...patch,themeId:'public'},settings);
    assert.equal(result.drafts.length,0);
    assert.ok(result.held.length);
  }
});
test('連絡先、認証情報と内部URLは全ての候補を止め、理由に原文を入れない',()=>{
  for (const field of ['fact','quote','common','source','alt','variant']) {
    for (const value of ['user@example.org','０９０１２３４５６７８','03-1234-5678','api_key=test-value','Bearer dummy_token','https://localhost/x']) {
      const patch=field==='variant'?{variants:{x:value}}:{[field]:value};
      const result=workRoute({...material,...patch,themeId:'dev'},options());
      assert.equal(result.drafts.length,0);
      assert.ok(result.held.length && !result.held.join('').includes(value));
    }
  }
});
test('固定HTTPS URL以外の画像は、削除して続行せず全体を保留',()=>{
  for(const imageUrl of [null,'data:image/png;base64,AA','http://example.org/p.jpg',
    'https://127.0.0.1/p.jpg','https://[::1]/p.jpg','https://private.local/p.jpg',
    'https://example.org/p.jpg?token=xxx','https://example.org/p.jpg#view',
    'https://user:pass@example.org/a.jpg','https://example.org/user%40example.org/p.jpg']) {
    assert.equal(workRoute({...material,imageUrl},options()).drafts.length,0);
  }
});
test('不正な設定、重複テーマ、Substack直送、入力経由の媒体追加を拒否',()=>{
  assert.equal(validateWorkSettings(options()),true);
  assert.equal(validateWorkSettings(options([])),true);
  for (const s of [null,options([theme,theme]),options([{...theme,mode:'mixed'}]),
    options([{...theme,keywords:['  ']}]),options([{...theme,channels:['substack']}]),
    options([{...theme,channels:['x','x']}]),{...options(),accounts:{x:'password=invalid'}}]) {
    assert.throws(()=>validateWorkSettings(s),Error);
    assert.throws(()=>workRoute(material,s),Error);
  }
  for (const arg of [null,{}, {fact:123}, {...material,variants:{substack:'本文'}}, {...material,common:42}])
    assert.equal(workRoute(arg,options()).drafts.length,0);
});
test('単独HTMLでも同じ判定ができる',()=>{
  const code=['writing','routes'].map(f=>readFileSync(new URL('../src/'+f+'.mjs', import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replaceAll('export function','function')).join('\n');
  const route=Function('"use strict";\n'+code+'\nreturn workRoute;')();
  assert.deepEqual(route(material,options()),workRoute(material,options()));
});
test('媒体ごとに日報、ひとこと、両方を選べる。媒体別の明示稿が優先',()=>{
  const formats={facebook:'short',linkedin:'both',x:'daily',threads:'daily',instagram:'both'};
  const t={...theme,formats};
  const {fact,quote}=material;
  const both=fact+'\n'+quote;
  const input={...material,variants:{threads:'手直しした本文'},common:'全媒体で共通'};
  const result=workRoute(input,options([t]));
  assert.deepEqual(result.drafts.map(d=>d.text),[quote,both,fact,'手直しした本文',both]);
  const same=workRoute(input,options([{...t,mode:'same'}]));
  assert.deepEqual(same.drafts.map(d=>d.text),channels.map(()=>input.common));
  const noQuote=workRoute({...material,quote:''},options([{...t,formats:{instagram:'short',x:'both'}}]));
  assert.deepEqual(noQuote.drafts.map(d=>d.channel),['facebook','linkedin','x']);
});
test('無効な振り分け方法・転載先の設定は拒否',()=>{
  for(const formats of [false,null,['x'],{x:'auto'},{substack:'daily'},{other:'short'}])
    assert.throws(()=>validateWorkSettings(options([{...theme,formats}])),Error);
});
test('note は日報が既定。個別の指定稿やアカウントも適用できる',()=>{
  const settings=options([{...theme,channels:['note','x']}]);
  settings.accounts.note='@writer';
  const result=workRoute(material,settings);
  assert.deepEqual(result.drafts.map(d=>d.channel),['x','note']);
  assert.equal(result.drafts[1].text,material.fact);
  assert.equal(result.drafts[1].account,'@writer');
  assert.equal(workRoute({...material,variants:{note:'別稿'}},settings).drafts[1].text,'別稿');
  settings.themes[0].formats={note:'both'};
  assert.equal(workRoute(material,settings).drafts[1].text,material.fact+'\n'+material.quote);
});
const profile=(label,kind='account',plan='standard')=>({label,kind,plan});
test('YouTubeとTikTokは動画用の原稿を作れる',()=>{
 const settings=options([{...theme,channels:['youtube','tiktok']}]);
 const variants={youtube:'表題\n概要',tiktok:'一言。'};
 assert.deepEqual(workRoute(material,settings).drafts.map(p=>p.text),[material.fact,material.quote]);
 assert.deepEqual(workRoute({fact:material.fact,variants},settings).drafts.map(p=>p.text),Object.values(variants));
});
test('同一媒体・別アカウントへテーマごとに振り分け、Xの重複配信だけ止める',()=>{
 const t={...theme,channels:['x','threads']};
 const other={...t,id:'other',targets:{threads:'@b',x:'@b'}};
 const settings={...options([t,{...t,id:'dup'},other]),profiles:{x:[profile('@sample'),profile('@b')],threads:[profile('@a'),profile('@b')]}};
 settings.accounts.threads='@a';
 const result=workRoute(material,settings);
 assert.deepEqual(result.drafts.map(p=>[p.channel,p.account]),[['x','@sample'],['threads','@a'],['threads','@b']]);
 assert.match(result.held[0],/X/);
 assert.deepEqual(workRoute({...material,themeId:'other'},settings).drafts.map(p=>p.account),['@b','@b']);
});
test('複数アカウントの種類、件数、利用プラン、未登録の投稿先を検査する',()=>{
 const make=(c,n,kind)=>({[c]:Array.from({length:n},(_,i)=>profile('label'+i,kind))});
 const s={...options(),accounts:{},xPlan:'premium',notePlan:'standard'};
 for(const profiles of [make('x',10),make('facebook',4,'profile'),make('linkedin',3,'page'),make('note',6),make('youtube',100,'channel')])
   assert.equal(validateWorkSettings({...s,profiles}),true);
 for(const profiles of [null,make('facebook',2,'personal'),make('facebook',5,'profile'),make('linkedin',2,'personal'),make('facebook',1,'account'),
   make('linkedin',1,'profile'),make('x',11),make('youtube',101,'channel'),{x:[profile('name'),profile('ＮＡＭＥ')]},{x:[profile('user@example.com')]},
   {x:[profile('test','account','unsupported')]},{note:[{...profile('public'),token:'secret'}]}])
   assert.throws(()=>validateWorkSettings({...s,profiles}));
 for(const patch of [{xPlan:'standard'},{notePlan:'free'},{themes:[{...theme,targets:{x:'@missing'}}]},
   {accounts:{x:'@missing'},profiles:make('x',1)},{themes:[{...theme,targets:{youtube:'label0'}}],profiles:make('youtube',1)}])
   assert.throws(()=>validateWorkSettings({...s,...patch}));
});
test('X個別原稿の25,000字はUnicodeコードポイントで数える',()=>{
 const x='🐈'.repeat(25000);
 assert.equal(workRoute({...material,variants:{x}},options()).drafts.find(p=>p.channel==='x').text,x);
 assert.equal(workRoute({...material,variants:{x:x+'a'}},options()).drafts.length,0);
});

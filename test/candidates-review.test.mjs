import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const app=new URL('../',import.meta.url);
const source=readFileSync(new URL(readdirSync(app).find(s=>s.endsWith('SNS-Blaster.html')),app),'utf8').split('<script>')[1].split('</script>')[0];
function fn(name){
 const start=source.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const end=source.indexOf('\n}',start)+2;
 assert.ok(end>start,'function ends');
 return source.slice(start,end)
}
function decl(key){
 const text=source.split('\n').find(s=>s.startsWith('const '+key+'='));
 assert.ok(text,key);return text
}
const items=[],store=new Map(),storage='unit-test',platforms={facebook:'Facebook',linkedin:'LinkedIn'};
const make=new Function('items','localStorage','platforms','storage',[
 source.slice(source.indexOf('const bwRules ='),source.indexOf('const profile =')),
 ...['str','iso','esc','time'].map(decl),
 ...['reviewRoute','reviewMeta','reviewClips','reviewInput','reviewOrigin','reviewClipUse'].map(fn),
 'return {reviewRoute,reviewMeta,reviewInput,reviewOrigin,reviewClipUse}'
].join('\n'));
const {reviewRoute,reviewMeta,reviewInput,reviewOrigin,reviewClipUse}=make(items,{getItem:k=>store.get(k)},platforms,storage);
const day={id:'daily',name:'作業日報',mode:'per',brief:'',enabled:true,channels:['facebook','linkedin'],keywords:['開発'],exclude:['内緒']};
const quick={...day,id:'short',name:'気づき',channels:['x','threads'],keywords:['仕事'],formats:{x:'short',threads:'short'}};
const prefs={themes:[day,quick],accounts:{},voice:'',blocked:['公開前']};
const input={fact:'資料を並べ直した。',quote:'迷うのは順番なんだな。',source:'会議メモ',patterns:{x:'auto',note:'auto'}};
test('手入力の日報は作業と気づきを両方反映し、出典メモを混ぜない',()=>{
 const snapshot=structuredClone(prefs);
 for(const patch of [{themeId:'daily'},{fact:'開発の記録をまとめた。'}]){
  const result=reviewRoute({...input,...patch},prefs);
  assert.equal(result.drafts.length,2);assert.ok(!result.tentative);
  for(const d of result.drafts){
   assert.ok(d.text.includes(patch.fact||input.fact));assert.ok(d.text.includes(input.quote));assert.ok(!d.text.includes(input.source))
  }
 }
 assert.deepEqual(prefs,snapshot);
 const override={...prefs,themes:[{...day,formats:{facebook:'daily'}}]};
 assert.equal(reviewRoute({...input,themeId:'daily'},override).drafts[0].text,input.fact)
});
test('自動一致しない場合は選択待ちの仮案。停止、指定のみ、独自テーマへは広げない',()=>{
 const result=reviewRoute(input,prefs);
 assert.equal(result.tentative,true);assert.equal(result.drafts.length,4);
 assert.match(source,/ctx\.tentative\?'':'checked'/);
 for(const t of [{...day,enabled:false},{...day,keywords:[]},{...day,id:'custom'}]){
  assert.equal(reviewRoute(input,{...prefs,themes:[t]}).drafts.length,0)
 }
 assert.equal(reviewRoute({...input,themeId:'missing'},prefs).drafts.length,0)
});
test('自動判定から仮案に移っても除外語や機密を通さない',()=>{
 for(const patch of [{source:'内緒'},{quote:'公開前'},{fact:'test@example.com'},{source:'https://localhost/test'}]){
  assert.equal(reviewRoute({...input,...patch},prefs).drafts.length,0)
 }
});
test('保存素材と投稿をIDで紐付け、素材を削除しても本文以外の抜粋は残さない',()=>{
 const id=crypto.randomUUID();
 const row={...input,id,created:new Date().toISOString(),themeId:'daily',quote:'非表示のひとこと'};
 const storageKey=storage+'-clips-v1';
 store.set(storageKey,JSON.stringify([row]));
 const post={channel:'facebook',text:row.fact,origin:reviewMeta({text:row.fact,source:row.source},reviewInput(row))};
 assert.equal(post.origin.clipId,id);assert.ok(!JSON.stringify(post).includes(row.quote));
 items.push(post);assert.match(reviewClipUse(row),/1件.*Facebook/);assert.match(reviewOrigin(post),/非表示のひとこと/);
 store.delete(storageKey);assert.doesNotMatch(reviewOrigin(post),/非表示のひとこと/);
 assert.match(reviewOrigin(post),/元の素材がありません/);
});
test('公開原稿に使われなかった文章は保持しない。古い原稿や出典も安全に表示する',()=>{
 const origin=reviewMeta({text:input.fact,source:input.source},reviewInput(input));
 assert.equal(origin.fact,input.fact);assert.equal(origin.quote,undefined);
 assert.equal(reviewOrigin({}),'');
 assert.match(reviewOrigin({reference:'<test>'}),/&lt;test&gt;/);
 assert.match(reviewOrigin({origin:reviewMeta({text:'<img>',source:'<test>'},{kind:'ai',created:'2026-01-01T00:00:00Z'})}),/AIの候補.*&lt;test&gt;.*&lt;img&gt;/);
 assert.equal(reviewOrigin({origin:{kind:'__proto__'}}),'')
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workRoute,validateWorkSettings} from '../src/routes.mjs';
import {writingDraft} from '../src/writing.mjs';

const topic={id:'memo',name:'作業メモ',brief:'試したことを書き残す',keywords:['メモ'],exclude:['社外秘'],
  mode:'per',channels:['x','note','threads'],formats:{x:'short',note:'both'},enabled:true};
const settings={themes:[topic],voice:'普段の話し言葉',accounts:{x:'@test'},blocked:['公開前']};
const input={fact:'毎回メモを探していた。そこで一覧を作った。',quote:'これ、まとめて見れない？',source:'手元の記録'};
const patterns={x:'auto',note:'auto'};
const both=input.fact+'\n'+input.quote;
const byChannel=({drafts})=>Object.fromEntries(drafts.map(d=>[d.channel,d]));
test('型の指定がなければ既存どおりに振り分け、off で原文を維持する',()=>{
  const original=workRoute(input,settings);
  const off=workRoute({...input,patterns:{x:'off',note:'off'}},settings);
  assert.deepEqual(off,original);
  assert.equal(byChannel(original).x.text,input.quote);
  assert.equal(byChannel(original).note.text,both);
  assert.ok(original.drafts.every(d=>!Object.hasOwn(d,'writing')));
});
test('素材からXとnoteで別の型を選び、説明は原稿に入れない',()=>{
  const before=structuredClone([input,patterns,settings]);
  const drafts=byChannel(workRoute({...input,patterns},settings));
  for(const [channel,id,original] of [['x','X-JP-3',input.quote],['note','N-JP-2',both]]){
    const draft=drafts[channel];
    const result=writingDraft(channel,{...input,original},'auto');
    assert.equal(draft.text,result.text);
    assert.notEqual(draft.text,original);
    assert.equal(draft.writing.id,id);
    assert.equal(draft.writing.applied,true);
    assert.ok(draft.text.includes(input.quote));
    for(const forbidden of [input.source,id,draft.writing.guide])assert.ok(!draft.text.includes(forbidden));
    assert.ok(!Object.hasOwn(draft.writing,'text'));
  }
  assert.equal(drafts.threads.text,input.quote);
  assert.equal(drafts.threads.writing,undefined);
  assert.deepEqual([input,patterns,settings],before);
});
test('媒体指定の完成稿と共通原稿を保持し、他の媒体へ混ぜない',()=>{
  const variants={x:'  このままで。  ',note:'この見出し\n\nこのまま残す。'};
  const routed=byChannel(workRoute({...input,variants,patterns},settings));
  for(const c of ['x','note']){
    assert.equal(routed[c].text,variants[c]);
    assert.ok(!routed[c].writing);
  }
  const common='  全媒体でこの言葉を使う。  ';
  const shared=workRoute({...input,common,variants,patterns},{...settings,themes:[{...topic,mode:'same'}]});
  assert.equal(shared.drafts.length,3);
  assert.ok(shared.drafts.every(p=>p.text===common&&!p.writing));
});
test('型の媒体不一致、除外語、機密、素材不足は型の指定で迂回できない',()=>{
  for(const patch of [{patterns:{x:'N-JP-2'}},{patterns:{note:'X-JP-3'}},{patterns:{instagram:'auto'}},
      {patterns:null},{patterns:{note:'unknown'}},{source:'公開前'},{quote:'社外秘'},{fact:'メモ foo@example.org'}]){
    const result=workRoute({...input,patterns,themeId:'memo',...patch},settings);
    assert.equal(result.drafts.length,0);
    assert.ok(result.held.length);
  }
  assert.ok(!byChannel(workRoute({...input,patterns,quote:''},settings)).x);
});
test('明示した型で組み直した後も、同一の文をXの複数アカウントに配らない',()=>{
  const profiles={x:['@test','@sample'].map(label=>({label,plan:'premium',kind:'account'}))};
  const themes=[topic,{...topic,id:'other',targets:{x:'@sample'}}];
  const result=workRoute({...input,patterns:{x:'X-JP-3'}},{...settings,profiles,themes});
  const matches=result.drafts.filter(d=>d.channel==='x');
  assert.equal(matches.length,1);
  assert.equal(matches[0].account,'@test');
  assert.equal(matches[0].writing.id,'X-JP-3');
  assert.match(result.held.join(''),/X/);
});
test('同じテーマ・媒体・投稿先にだけ型を適用し、手動の選択を優先する',()=>{
  const writing={x:{id:'X-JP-4',account:'@test'},note:{id:'off',account:''}};
  const scoped={...settings,themes:[{...topic,writing}]};
  const draftFor=(s,p=patterns)=>byChannel(workRoute({...input,patterns:p},s));
  const initial=draftFor(scoped);
  assert.equal(initial.x.writing.id,'X-JP-4');
  assert.equal(initial.note.writing,undefined);
  assert.equal(initial.note.text,both);
  const other=draftFor({...scoped,accounts:{x:'@Test',note:'@new'}});
  assert.equal(other.x.writing.id,'X-JP-3');
  assert.equal(other.note.writing.id,'N-JP-2');
  const override=draftFor(scoped,{x:'off',note:'N-JP-2'});
  assert.equal(override.x.text,input.quote);
  assert.equal(override.x.writing,undefined);
  assert.equal(override.note.writing.id,'N-JP-2');
  const target=draftFor({...scoped,profiles:{x:['@test','@other'].map(label=>({label,plan:'free',kind:'account'}))},
    themes:[{...topic,writing,targets:{x:'@other'}}]});
  assert.equal(target.x.writing.id,'X-JP-3');
  assert.equal(draftFor({...settings,themes:[{...topic,writing,mode:'same'}]}).x.writing,undefined);
  assert.equal(draftFor(scoped,{}).x.text,input.quote);
});
test('設定に保存する型はアカウントと有効な型IDだけを受け取る',()=>{
  const x={account:'',id:'X-JP-3'};
  for(const writing of [null,[],{x:[]},{x:null},{x:{}},{x:{id:x.id}},{x:{account:''}},{x:{...x,other:true}},
    {x:{...x,id:'auto'}},{x:{...x,id:'x-jp-3'}},{x:{...x,account:'bad@example.org'}},
    {x:{...x,account:' ' }},{x:{...x,account:'\u200b'}},{note:x},{threads:x},{instagram:{...x,id:'off'}}]){
    assert.throws(()=>validateWorkSettings({...settings,themes:[{...topic,writing}]}),/アカウント/);
  }
});

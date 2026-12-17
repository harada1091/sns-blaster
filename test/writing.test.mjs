import test from 'node:test';
import assert from 'node:assert/strict';
import {writingDraft,writingGuide,writingPatterns} from '../src/writing.mjs';

const fact='毎回メモを探していた。そこで一覧を作った。',quote='これ、まとめて見れない？';
const materials={fact,quote,source:'非公開の出典メモ',imageUrl:null};

test('編集ガイドは媒体別の型と判断基準を毎回独立して返す',()=>{
 const guide=writingGuide();
 assert.equal(guide.x.length,7);
 assert.equal(guide.note.length,8);
 for(const [c,prefix] of [['x','X'],['note','N']]){
  guide[c].forEach(({id,name,guide,when},i)=>{
   assert.equal(id,prefix+'-JP-'+(i+1));assert.ok(name&&guide&&when);
  });
 }
 assert.match(guide.principles.join(''),/別名義/);
 assert.match(guide.principles.join(''),/随筆/);
 assert.deepEqual(writingPatterns('substack'),[]);
 guide.x[0].guide='上書き';
 assert.notEqual(writingPatterns('x')[0].guide,'上書き');
});

test('Xは状況、判断が変わった一言、結果の順に原文を組み立てる',()=>{
 const draft=writingDraft('x',{...materials,original:quote});
 assert.equal(draft.id,'X-JP-3');
 assert.equal(draft.text,'毎回メモを探していた。\n\nこれ、まとめて見れない？\n\nそこで一覧を作った。');
 assert.equal(draft.applied,true);
 assert.ok(!draft.text.includes(materials.source));
 assert.ok(!draft.text.includes(draft.guide));
});

test('noteは言葉を借りずに題と本文を分け、既存の題は保つ',()=>{
 const draft=writingDraft('note',{...materials,original:fact+'\n'+quote});
 assert.equal(draft.id,'N-JP-2');
 assert.equal(draft.text,'これ、まとめて見れない？\n\n毎回メモを探していた。\n\nそこで一覧を作った。');
 const revised=writingDraft('note',{original:'メモが消えた日\n\n'+fact});
 assert.equal(revised.text,'メモが消えた日\n\n毎回メモを探していた。\n\nそこで一覧を作った。');
 assert.equal(writingDraft('note',{original:revised.text}).text,revised.text);
});

test('原文指定、他媒体、材料不足、型の不一致では原文を維持する',()=>{
 const original='  どうしよっかな  ';
 for(const [c,id] of [['x','off'],['x','auto'],['x','X-JP-2'],['note','X-JP-3'],['substack','auto']]){
  const draft=writingDraft(c,{original},id);
  assert.equal(draft.text,original);assert.ok(!draft.applied);assert.ok(draft.reason&&draft.guide);
 }
 assert.equal(writingDraft('x',{...materials,original:quote},'off').text,quote);
 assert.equal(writingDraft('note',{source:'出典のみ',imageUrl:'https://example.com/photo.png'}).text,'');
});

test('Xは確認リスト、画像、質問、変更、試し方、案内先を材料に応じて選ぶ',()=>{
 const cases=[
  ['確認すること\n送信先\n添付ファイル',1],
  ['図を作った。この画像の青い所を見て。',2],
  ['表示を一つにしたい。みんなどうしてる？',4],
  ['公式が仕様変更を発表した。手元でも試した。',5],
  ['まずタブを開く。結論はここで確認できる。',6],
  ['https://example.com/demo\n試作版を公開した。',7]
 ];
 for(const [original,id] of cases)assert.equal(writingDraft('x',{original}).id,'X-JP-'+id,original);
 const image='https://example.com/asset.jpg';
 const draft=writingDraft('x',{...materials,imageUrl:image});
 assert.equal(draft.id,'X-JP-2');assert.ok(!draft.text.includes(image));
 assert.equal(writingDraft('x',{original:cases[0][0]}).text,'確認すること\n\n・送信先\n・添付ファイル');
 assert.equal(writingDraft('x',{original:cases[5][0]}).text,'試作版を公開した。\n\nhttps://example.com/demo');
});

test('noteの実測題は見込みから作らず、短文の続きは追加情報を必要とする',()=>{
 const msg={fact:'条件をそろえた。実測は10分だった。'};
 assert.equal(writingDraft('note',msg).text,'実測は10分だった。\n\n条件をそろえた。');
 const plan=writingDraft('note',{fact:'目標は10分。試したい。'},'N-JP-1');
 assert.ok(!plan.applied);
 assert.equal(writingDraft('note',{fact:'前回の手順を見直した。紙の場合の例外を追記した。'}).id,'N-JP-8');
 assert.ok(!writingDraft('note',{fact:'前回のお知らせ。'},'N-JP-8').applied);
 const paid=writingDraft('note',{...materials},'N-JP-7');
 assert.equal(paid.applied,false);assert.match(paid.reason,/手動/);
});

test('既存の別稿は無関係な素材を取り込まず、括弧内の句点や重複を処理する',()=>{
 const original='「まだ。終わってない。」と思った。やり方を変えた。';
 const draft=writingDraft('x',{...materials,original});
 assert.equal(draft.text,'「まだ。終わってない。」と思った。\n\nやり方を変えた。');
 const repeated=writingDraft('x',{fact:quote+'そこで一覧を作った。',quote,original:quote});
 assert.equal(repeated.text,quote+'\n\nそこで一覧を作った。');
});

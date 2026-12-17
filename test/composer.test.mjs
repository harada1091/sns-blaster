import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wpDefinition, wpFields, wpParts, wpComposeText, wpKind, wpAttachmentRule,
  wpOptionsOK, wpIsPublic, wpManualOnly, wpProblems
} from '../src/composer.mjs';

const post = (channel, compose = {}, text = '今週の記録', extra = {}) =>
  ({channel, compose, text, ...extra});
const problems = (...args) => wpProblems(post(...args)).join('\n');

test('9媒体の初期フォームに重複する項目がなく、既定の選択肢を再読込できる', () => {
  for (const channel of ['facebook','linkedin','x','threads','instagram','note','youtube','tiktok','substack']) {
    const spec = wpDefinition(channel);
    assert.ok(spec.body);
    const fields = wpFields(channel);
    assert.equal(new Set(fields.map(f => f[0])).size, fields.length);
    const defaults = Object.fromEntries(fields.map(([key,,v]) => [key, Array.isArray(v) ? v[0] : '']));
    assert.ok(wpOptionsOK(channel, {...defaults, kind:wpKind({channel})}));
  }
  assert.throws(() => wpDefinition('__proto__'));
  assert.throws(() => wpDefinition('unregistered'));
});

test('旧版のnote・動画原稿の先頭行を分離し、通常投稿と転載は原文を維持する', () => {
  for (const c of ['note','youtube']) {
    assert.deepEqual(wpParts(c,'題名\r\n\r\n本文\n次の行'), {head:'題名',body:'本文\n次の行'});
    assert.deepEqual(wpParts(c,'題名\n本文'), {head:'題名',body:'本文'});
    assert.deepEqual(wpParts(c,'題名'), {head:'題名',body:''});
    assert.equal(wpComposeText(c,'題名','本文\n次の行'),'題名\n\n本文\n次の行');
  }
  for (const c of ['x','threads','substack','instagram','tiktok','facebook','linkedin']) {
    const text = '１行目\n\n  本文\n';
    assert.deepEqual(wpParts(c,text), {head:'',body:text});
    assert.equal(wpComposeText(c,'別のタイトル',text),text);
  }
});

test('添付の種類と上限を投稿形式に合わせる', () => {
  assert.equal(wpAttachmentRule('x','ポスト').max,4);
  assert.equal(wpAttachmentRule('instagram','フィード').max,20);
  for (const [c,k] of [['instagram','リール'],['youtube','ショート'],['tiktok','']]) {
    const rule = wpAttachmentRule(c,k);
    assert.equal(rule.accept,'video/*');
    assert.equal(rule.max,1);
  }
  assert.equal(wpAttachmentRule('note','').accept,'image/*');
  assert.equal(wpAttachmentRule('linkedin','資料').accept,'application/pdf');
  for (const [c,k] of [['x','投票'],['linkedin','アンケート'],['substack','']]) {
    assert.equal(wpAttachmentRule(c,k),null);
  }
});

test('異なる媒体の設定、未定義の値、壊れたバックアップを受け付けない', () => {
  assert.equal(wpOptionsOK('instagram',undefined),true);
  assert.equal(wpOptionsOK('instagram',{kind:'リール',also:'オン'}),true);
  for (const value of [null, [], {kind:'資料'}, {reply:'全員'}, {comments:'友達'},
    {collab:42}, {place:'あ'.repeat(12001)}, JSON.parse('{"__proto__":"ok"}')]) {
    assert.equal(wpOptionsOK('instagram',value),false);
  }
});

test('有料・限定公開・自分のみ・非公開・未選択は公開転載の対象にしない', () => {
  for (const [channel,visibility] of [
    ['facebook','自分のみ'],['facebook','友達'],['linkedin','グループ'],['linkedin','つながりのみ'],
    ['youtube','限定公開'],['youtube','非公開'],['youtube','選択してください'],['tiktok','友達'],['tiktok','フォロワー']
  ]) {
    const p=post(channel,{visibility});
    assert.equal(wpIsPublic(p),false);
    assert.equal(wpManualOnly(p),true);
  }
  assert.equal(wpIsPublic(post('note',{priceType:'有料'})),false);
  assert.equal(wpIsPublic(post('threads',{},'本文',{privateRecord:true})),false);
  for (const [c,v] of [['youtube','公開'],['tiktok','誰でも'],['linkedin','すべての人']])
    assert.equal(wpIsPublic(post(c,{visibility:v})),true);
});

test('配信処理が扱えない設定や端末内の添付を黙って落として送信しない', () => {
  assert.equal(wpManualOnly({channel:'x',text:'旧版の原稿'}),false);
  assert.equal(wpManualOnly(post('facebook',{visibility:'公開'})),false);
  for(const p of [
    post('x',{kind:'投票'}), post('instagram',{kind:'リール'}), post('threads',{topic:'仕事'}),
    post('linkedin',{comments:'オフ'}), post('instagram',{collab:'@collab'}),
    post('substack',{},'本文',{needsAttachment:true}), post('x',{},'本文',{attachments:[{}]}),
    post('facebook',{},'本文',{cover:[{}]}), post('youtube',{visibility:'公開'}),
    post('tiktok',{visibility:'誰でも'}), post('note',{priceType:'無料'})
  ]) assert.equal(wpManualOnly(p),true);
});

test('noteは見出し・本文、ハッシュタグの数と文字数、プラン別の価格を検査する', () => {
  assert.match(problems('note',{},'\n\n本文'),/タイトル/);
  assert.match(problems('note',{},'記事タイトル'),/本文/);
  const check=(price,plan='standard',tags='')=>wpProblems(post('note',{
    priceType:'有料',price,boundary:'第2章',tags
  },'題名\n\n本文\n第2章\n続き'),plan).join('\n');
  assert.equal(check('100'),'');
  assert.equal(check('50000'),'');
  assert.equal(check('100000','premium'),'');
  for(const price of ['99','50001','100.5','非数値'])assert.match(check(price),/価格/);
  assert.match(check('100001','premium'),/価格/);
  const tags=Array.from({length:10},(_,i)=>'＃'+i+'あ'.repeat(29)).join('、');
  assert.equal(check('100','standard',tags),'');
  for(const bad of [tags+' #追加','あ'.repeat(31)])assert.match(check('100','standard',bad),/タグ/);
});

test('YouTubeのタイトル・説明欄、視聴者、TikTokの公開範囲と秒数', () => {
  const v={audience:'子ども向けではない',visibility:'公開'};
  const clip={attachments:[{type:'video/mp4'}]};
  assert.equal(problems('youtube',v,'題'.repeat(100)+'\n\n'+'文'.repeat(5000),clip),'');
  assert.match(problems('youtube',v,'題'.repeat(101),clip),/タイトル/);
  assert.match(problems('youtube',v,'題\n\n'+'文'.repeat(5001),clip),/説明/);
  assert.match(problems('youtube'),/子ども/);
  assert.match(problems('tiktok'),/公開/);
  assert.match(problems('tiktok',{visibility:'誰でも',frame:'-1'}),/秒/);
  assert.equal(problems('tiktok',{visibility:'誰でも',frame:'0.5'},'字幕',clip),'');
});

test('Threadsの本文と長文添付は別々に数える', () => {
  const v={extra:'文'.repeat(10000)}, text='🍎'.repeat(500);
  assert.equal(problems('threads',v,text),'');
  assert.match(problems('threads',v,text+'追'),/500/);
  assert.match(problems('threads',{extra:v.extra+'追'},text),/長文/);
});

test('Xの投票期間・回答長・選択肢の欠落を確認する', () => {
  const poll={kind:'投票',poll1:'A',poll2:'い'.repeat(25),minutes:'5'};
  assert.equal(problems('x',poll),'');
  assert.equal(problems('x',{...poll,minutes:'10080',poll3:'C',poll4:'D'}),'');
  for (const minutes of ['4','10081','10.5','']) assert.match(problems('x',{...poll,minutes}),/期間/);
  for (const patch of [{poll2:''},{poll1:'a'.repeat(26)},{poll4:'D'}])
    assert.match(problems('x',{...poll,...patch}),/選択肢/);
});

test('LinkedInのグループ、資料、アンケートを個別に検査する', () => {
  assert.match(problems('linkedin',{visibility:'グループ'}),/グループ/);
  assert.match(problems('linkedin',{kind:'資料'}),/PDF/);
  assert.match(problems('linkedin',{},'あ'.repeat(3001)),/3,000/);
  const poll={kind:'アンケート',question:'問'.repeat(140),poll1:'A',poll2:'B'.repeat(30),duration:'3日'};
  assert.equal(problems('linkedin',poll),'');
  assert.match(problems('linkedin',{...poll,question:poll.question+'?'}),/質問/);
  assert.match(problems('linkedin',{...poll,poll2:poll.poll2+'B'}),/選択肢/);
});

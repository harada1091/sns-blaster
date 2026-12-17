import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertShareable, draftPosts} from '../src/editor.mjs';

const env = {OPENAI_API_KEY:'unit-test-placeholder', OPENAI_MODEL:'test-model'};
const fact = '仕分けの画面を調整中。';
const quote = '  これ、\nここに置きたいな。 ';
const style = '普段の話し方を残す';
const imageUrl = 'https://example.org/board.jpeg';
const alt = '仕分けの画面';
const input = {fact,quote,style,imageUrl,alt};
const aiInput = {...input, useAI:true};
const aiDrafts = {daily:fact, short:quote, caption:'調整中。'};
const reply = data => Response.json({
  status:'completed',
  output:[
    {type:'reasoning'},
    {type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(data)}]},
  ],
});

test('入力どおりの原文。API設定があっても通常時は外部通信なし', async () => {
  let calls = 0;
  const posts = await draftPosts(input,env,() => { calls++; });
  assert.equal(calls,0);
  assert.deepEqual(posts, [
    {channels:['facebook','linkedin'],text:fact,imageUrl:null,alt:''},
    {channels:['x','threads'],text:quote,imageUrl:null,alt:''},
    {channels:['instagram'],text:quote,imageUrl,alt},
  ]);
});

test('発言だけなら短文、事実だけなら日報。画像があれば事実だけでもキャプション可',async () => {
  const onlyQuote = await draftPosts({quote});
  assert.deepEqual(onlyQuote,[{channels:['x','threads'],text:quote,imageUrl:null,alt:''}]);
  assert.deepEqual(await draftPosts({fact}),[{channels:['facebook','linkedin'],text:fact,imageUrl:null,alt:''}]);
  assert.equal((await draftPosts({fact,imageUrl}))[1].text, fact);
  await assert.rejects(draftPosts({fact:' ', style, imageUrl}),/入力/);
});

test('メール・電話・秘密・内部URLを外部送信前に拒否しエラーに元の内容を残さない', async () => {
  let calls = 0;
  const reject = async (field,value) => {
    await assert.rejects(draftPosts({...aiInput,[field]:value},env,() => { calls++; }),
      error => /連絡先|認証情報/.test(error.message) && !error.message.includes(value));
  };
  await reject('fact', 'demo@example.org');
  await reject('quote', '例の番号は０９０－１２３４－５６７８');
  await reject('style', '03-1234-5678');
  await reject('alt', 'api_key=REDACTED');
  await reject('imageUrl','https://example.org/a?token=REDACTED');
  await reject('imageUrl','https://example.org/demo%40example.org/photo.jpg');
  await reject('style','Bearer SAMPLE_VALUE');
  await reject('fact','-----BEGIN PRIVATE KEY-----');
  await reject('imageUrl','https://localhost/private');
  await reject('fact',env.OPENAI_API_KEY);
  assert.equal(calls,0);
  assert.doesNotThrow(() => assertShareable('2026-12-17の記録、達成率100%。',null));
});

test('未設定または不正入力ではリクエストを作らない',async () => {
  let calls = 0;
  const noSend = () => {calls++;};
  for(const missing of ['OPENAI_API_KEY','OPENAI_MODEL']) {
    await assert.rejects(draftPosts(aiInput,{...env,[missing]:''},noSend),/設定/);
  }
  for(const patch of [{useAI:'false'},{imageUrl:'file:///tmp/q'},{imageUrl:'https://example.org/a.jpg?q=x'},
                        {imageUrl:'http://example.org'},{fact:5},{fact:'x'.repeat(10001)}]) {
    await assert.rejects(draftPosts({...aiInput,...patch},env,noSend));
  }
  assert.equal(calls,0);
});

test('Responses APIには公開用の素材と文体だけを送り、宛先や画像はコードで割り当てる', async () => {
  let args;
  const posts = await draftPosts({...aiInput, channel:'ignored', privateLog:'INTERNAL'},env,
      async (...params) => {args=params;return reply(aiDrafts);});
  const [url,opts]=args;
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Authorization,'Bearer '+env.OPENAI_API_KEY);
  const request=JSON.parse(opts.body);
  assert.equal(request.model,env.OPENAI_MODEL);
  assert.equal(request.store,false);
  assert.equal(request.text.format.type,'json_schema');
  assert.equal(request.text.format.strict,true);
  assert.deepEqual(request.text.format.schema.required,['daily','short','caption']);
  assert.equal(request.text.format.schema.additionalProperties,false);
  assert.deepEqual(JSON.parse(request.input),{fact,quote,style,hasImage:true});
  assert.ok(!opts.body.includes(env.OPENAI_API_KEY));
  assert.deepEqual(posts[2],{channels:['instagram'],text:quote,imageUrl,alt,review:{state:'suggestion-only',suggested:aiDrafts.caption}});
});

test('AIを使っても素材のない種類を生成しない',async()=>{
  const posts=await draftPosts({fact,useAI:true},env,async()=>reply({daily:fact}));
  assert.deepEqual(posts,[{channels:['facebook','linkedin'],text:fact,imageUrl:null,alt:''}]);
});

test('拒否・不完全・不審な応答・通信異常では下書きを返さず内容も表示しない',async()=>{
  const sentinel = env.OPENAI_API_KEY;
  for(const mock of [
    ()=>{throw new Error(sentinel);},
    ()=>new Response(sentinel,{status:429}),
    ()=>new Response(sentinel),
    ()=>Response.json({status:'incomplete',output:[]}),
    ()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:sentinel}]}]}),
    ()=>reply({...aiDrafts,channels:['substack']}),
    ()=>reply({...aiDrafts,daily:sentinel}),
    ()=>reply({...aiDrafts,caption:'example@example.org'}),
    ()=>reply({...aiDrafts,short:'作業を15分短縮'}),
    ()=>reply({...aiDrafts,daily:'https://example.org'}),
  ]){
    await assert.rejects(draftPosts(aiInput,env,mock),
      error=> /AIの下書き/.test(error.message) && !error.message.includes(sentinel));
  }
  await assert.rejects(
    draftPosts({...aiInput,fact:'120件'},env,()=>reply({...aiDrafts,daily:'20件'})),
    /AIの下書き/);
});

test('質的な言い足し・否定の切り取り・語尾の改変は公開候補に適用しない',async()=>{
 const original='  まだ完了じゃない。\nまあ、いいかも。  ';const input={fact:'色を調整した。',quote:original,useAI:true};
 for(const proposed of ['これで誰もが安心できる。','完了','まあ、いい。','感動した。']){
 const posts=await draftPosts(input,env,async()=>reply({daily:'色を調整した。',short:proposed}));const post=posts.find(p=>p.channels.includes('x'));
 assert.equal(post.text,original);assert.deepEqual(post.review,{state:'suggestion-only',suggested:proposed});assert.equal(post.approved,undefined);
 }
});

test('空欄または空白だけのAI提案で元の候補を欠落させない',async()=>{
 const originals=await draftPosts(input);
 for(const proposals of [{daily:'',short:'感動した。',caption:' \n '},{daily:'',short:' \t ',caption:''},{daily:fact,short:quote.trim(),caption:' '}]){
   const posts=await draftPosts(aiInput,env,async()=>reply(proposals));
   assert.deepEqual(posts.map(({review,...post})=>post),originals);
   assert.equal(posts[0].review,undefined);
   assert.deepEqual(posts[1].review,proposals.short==='感動した。'?{state:'suggestion-only',suggested:proposals.short}:undefined);
   assert.equal(posts[2].review,undefined);
 }
});

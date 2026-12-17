import test from 'node:test';
import assert from 'node:assert/strict';
import {publishMeta,checkMeta} from '../src/meta.mjs';

const env = {
  FB_PAGE_ID:'241', FB_PAGE_TOKEN:'test-fb',
  IG_USER_ID:'242', IG_TOKEN:'test-ig',
  THREADS_USER_ID:'243', THREADS_TOKEN:'test-th'
};
const text = {text:'投稿を一つにしたい。\n冒頭に A & B + 100% #日報',imageUrl:null,alt:''};
const image = {...text,imageUrl:'https://assets.example.org/p/abc.jpg?v=01&n=2',alt:'画面の例'};
const fb = {id:'241_10',from:{id:'241'},message:text.text,is_published:true,is_hidden:false,
  privacy:{value:'EVERYONE'},permalink_url:'https://www.facebook.com/241/posts/10'};
const th = {id:'31',owner:{id:'243'},text:text.text,media_type:'TEXT_POST',
  permalink:'https://www.threads.com/@demo/post/ABC'};
const ig = {id:'21',owner:{id:'242'},caption:text.text,media_type:'IMAGE',
  media_url:'https://img.example.org/abc.jpg',alt_text:image.alt,
  permalink:'https://www.instagram.com/p/ABC/'};
function mock(...responses) {
  const calls=[];
  async function fetcher(input,opts) {
    const url=new URL(input);
    calls.push({url,method:opts.method,headers:opts.headers,redirect:opts.redirect,
      form:Object.fromEntries(new URLSearchParams(opts.body))});
    const r = responses.shift();
    if (r instanceof Error) throw r;
    if (r instanceof Response) return r;
    if (!r) throw new Error('unexpected request');
    return Response.json(r);
  }
  return {calls,fetcher};
}
const paths = m => m.calls.map(c=>c.method+' '+c.url.pathname);

test('Facebook posts one text body, then reads the same post as the expected page',async()=>{
  const m=mock({id:fb.id},fb);
  const result=await publishMeta('facebook',text,env,m.fetcher);
  assert.deepEqual(result,{state:'published',providerId:fb.id,url:fb.permalink_url});
  assert.deepEqual(paths(m),['POST /v27.0/241/feed','GET /v27.0/241_10']);
  assert.equal(m.calls[0].form.message,text.text);
  for (const c of m.calls) {
    assert.equal(c.url.origin,'https://graph.facebook.com');
    assert.equal(c.headers.Authorization,'Bearer test-fb');
    assert.ok(!c.url.href.includes('test-fb') && !Object.hasOwn(c.form,'access_token'));
    assert.equal(c.redirect,'error');
  }
});

test('Facebook photo ID never substitutes for the published post ID, alt text is checked',async()=>{
  const post={...fb,attachments:{data:[{media_type:'photo',target:{id:'81'}}]}};
  const m=mock({id:'81',post_id:fb.id},post,{id:'81',alt_text:image.alt});
  const result=await publishMeta('facebook',image,env,m.fetcher);
  assert.equal(result.state,'published');
  assert.equal(result.providerId,fb.id);
  assert.deepEqual(paths(m),['POST /v27.0/241/photos','GET /v27.0/241_10','GET /v27.0/81']);
  assert.deepEqual(m.calls[0].form,{caption:image.text,url:image.imageUrl,alt_text_custom:image.alt,published:'true'});
  for (const frames of [[{id:'81'}],[{id:'80',post_id:fb.id},post],[{id:'81',post_id:fb.id},post,{id:'81',alt_text:'wrong'}]]) {
    const a=mock(...frames);
    assert.equal((await publishMeta('facebook',image,env,a.fetcher)).state,'unknown');
    assert.equal(a.calls.filter(c=>c.method==='POST').length,1);
  }
});

test('Instagram Login prepares an image and publishes its container exactly once',async()=>{
  const m=mock({id:'20'},{id:'20',status_code:'FINISHED'},{id:'21'},ig);
  const result=await publishMeta('instagram',image,env,m.fetcher);
  assert.deepEqual(result,{state:'published',providerId:ig.id,url:ig.permalink});
  assert.deepEqual(paths(m),['POST /v27.0/242/media','GET /v27.0/20','POST /v27.0/242/media_publish','GET /v27.0/21']);
  assert.ok(m.calls.every(c=>c.url.origin==='https://graph.instagram.com' && c.headers.Authorization==='Bearer test-ig'));
  assert.deepEqual(m.calls[0].form,{caption:image.text,image_url:image.imageUrl,alt_text:image.alt,cross_post_to_threads:'false'});
  assert.deepEqual(m.calls[2].form,{creation_id:'20'});
});

test('Threads supports text and a single image on a fixed origin',async()=>{
  for (const p of [text,image]) {
    const media=p===image ? {...th,media_type:'IMAGE',media_url:ig.media_url,alt_text:p.alt} : th;
    const m=mock({id:'30'},{id:'30',status:'FINISHED'},{id:'31'},media);
    const result=await publishMeta('threads',p,env,m.fetcher);
    assert.deepEqual(result,{state:'published',providerId:th.id,url:th.permalink});
    assert.deepEqual(paths(m),['POST /v1.0/243/threads','GET /v1.0/30','POST /v1.0/243/threads_publish','GET /v1.0/31']);
    assert.ok(m.calls.every(c=>c.url.origin==='https://graph.threads.com' && c.headers.Authorization==='Bearer test-th'));
    assert.equal(m.calls[0].form.media_type,p===text?'TEXT':'IMAGE');
    assert.equal(m.calls[0].form.text,p.text);
    assert.equal(m.calls[0].form.image_url,p.imageUrl ?? undefined);
    assert.deepEqual(m.calls[2].form,{creation_id:'30'});
  }
});

test('invalid inputs and configuration cannot send any request',async()=>{
  const m=mock();
  for (const [channel,p,patch] of [
    ['instagram',text],['instagram',{...image,imageUrl:'http://example.org/p.jpg'}],
    ['instagram',{...image,imageUrl:'https://example.org/p.png'}],
    ['facebook',{...text,text:'  '}],['threads',{...text,text:'字'.repeat(501)}],
    ['threads',text,{THREADS_VERSION:'//example.org'}],['facebook',text,{FB_PAGE_ID:'../me'}],
    ['facebook',text,{FB_PAGE_TOKEN:''}],['other',text],['__proto__',text]
  ]) {
    assert.equal((await publishMeta(channel,p,{...env,...patch},m.fetcher)).state,'failed');
  }
  assert.equal((await checkMeta('facebook',text,'../me',env,m.fetcher)).state,'unknown');
  assert.equal(m.calls.length,0);
});

test('an ambiguous write never triggers another POST or exposes secrets',async()=>{
  for (const response of [new Error('test-fb'),new Response('test-fb',{status:403}),
    {error:{message:'test-fb'}},new Response('invalid json'),{id:8000000000000000}]) {
    const m=mock(response);
    const r=await publishMeta('facebook',text,env,m.fetcher);
    assert.equal(r.state,'unknown');
    assert.ok(!JSON.stringify(r).includes('test-fb'));
    assert.equal(m.calls.length,1);
  }
});

test('preparation alone cannot confirm publication or trigger another attempt',async()=>{
  for (const status of [{id:'20',status_code:'PUBLISHED'},{id:'22',status_code:'FINISHED'},{id:'20'}, {id:'20',status_code:'ERROR'}]) {
    const m=mock({id:'20'},status);
    const r=await publishMeta('instagram',image,env,m.fetcher);
    assert.equal(r.state,status.status_code==='ERROR'?'failed':'unknown');
    assert.equal(r.providerId,undefined);
    assert.equal(m.calls.length,2);
  }
  const m=mock({id:'20'},{id:'20',status_code:'FINISHED'},{id:'20'});
  assert.equal((await publishMeta('instagram',image,env,m.fetcher)).state,'unknown');
  assert.equal(m.calls.length,3);
});

test('failed readback preserves post ID for a strictly read-only recheck',async()=>{
  const m=mock({id:fb.id},new Error(),fb);
  const r=await publishMeta('facebook',text,env,m.fetcher);
  assert.equal(r.state,'unknown');
  assert.equal(r.providerId,fb.id);
  const verified=await checkMeta('facebook',text,r.providerId,env,m.fetcher);
  assert.equal(verified.state,'published');
  assert.deepEqual(m.calls.map(c=>c.method),['POST','GET','GET']);
});

test('identity, text, media, visibility and destination mismatches stay unresolved',async()=>{
  for (const [channel,p,post,patches] of [
    ['facebook',text,fb,[{is_published:false},{is_hidden:true},{privacy:{value:'CUSTOM'}},{privacy:null},
      {targeting:{countries:['JP']}},{message:text.text+' '},{from:{id:'242'}},{permalink_url:'https://www.facebook.com.example.org/1'}]],
    ['instagram',image,ig,[{media_type:'VIDEO'},{media_url:null},{alt_text:'違う'},{caption:'変更'},{id:'11'},{owner:null}]],
    ['threads',text,th,[{is_private:true},{owner:{id:'244'}},{text:'違う'},{is_quote_post:true},{media_type:'IMAGE'},{permalink:null}]]
  ]) for (const patch of patches) {
    const m=mock({...post,...patch});
    const r=await checkMeta(channel,p,post.id,env,m.fetcher);
    assert.equal(r.state,'unknown');
    assert.deepEqual(m.calls.map(c=>c.method),['GET']);
  }
});

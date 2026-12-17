import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectInsights} from '../insights.mjs';

const env={IG_USER_ID:'11',IG_TOKEN:'ig-bearer',THREADS_USER_ID:'22',THREADS_TOKEN:'threads-bearer',
  FB_PAGE_ID:'33',FB_PAGE_TOKEN:'fb-bearer',X_USER_ID:'44',X_TOKEN:'x-bearer',YT_CHANNEL_ID:'UC55',
  YT_TOKEN:'yt-bearer',TIKTOK_OPEN_ID:'tt66',TIKTOK_TOKEN:'tt-bearer'};
const urls={instagram:'https://www.instagram.com/p/Abc/',threads:'https://threads.net/@work/post/A_b23',
  facebook:'https://www.facebook.com/work/posts/pfbidABC',x:'https://x.com/work/status/4567',
  youtube:'https://youtu.be/ABC12345678',tiktok:'https://www.tiktok.com/@work/video/999'};
const post=(channel,extra={})=>({id:channel,channel,account:'@work',publishedAt:'2026-11-30T19:00:00Z',
  url:urls[channel],text:'private-text',...extra});
const now=new Date('2026-12-16T20:00:00Z');
const lifetime=(name,value)=>({name,period:'lifetime',values:[{value}]});
const fixtures={
  'graph.instagram.com/v27.0/me':{user_id:'11',username:'work',account_type:'BUSINESS'},
  'graph.instagram.com/v27.0/11/media':{data:[{id:'123',permalink:urls.instagram}],paging:{next:'https://invalid.invalid/'}},
  'graph.instagram.com/v27.0/123/insights':{data:[lifetime('views',0),lifetime('saved',2),lifetime('comments',-1),
    lifetime('likes',null),{...lifetime('reach',33),period:'day'}]},
  'graph.threads.com/v1.0/me':{id:'22',username:'work'},
  'graph.threads.com/v1.0/22/threads':{data:[{id:'222',permalink:urls.threads.replace('.net','.com')}]},
  'graph.threads.com/v1.0/222/insights':{data:[lifetime('replies',2),lifetime('reposts',3),lifetime('quotes',4)]},
  'graph.facebook.com/v27.0/me':{id:'33',name:'Work',is_published:true},
  'graph.facebook.com/v27.0/33/published_posts':{data:[{id:'33_87',permalink_url:urls.facebook}]},
  'graph.facebook.com/v27.0/33_87/insights':{data:[lifetime('post_media_view',12),lifetime('post_reactions_like_total',4)]},
  'api.x.com/2/users/me':{data:{id:'44',username:'work',protected:false}},
  'api.x.com/2/tweets/4567':{data:{id:'4567',author_id:'44',public_metrics:{impression_count:123,bookmark_count:2,like_count:5}}},
  'www.googleapis.com/youtube/v3/channels':{items:[{id:'UC55',snippet:{customUrl:'@work'}}]},
  'www.googleapis.com/youtube/v3/videos':{items:[{id:'ABC12345678',snippet:{channelId:'UC55'},status:{privacyStatus:'public'},
    statistics:{viewCount:'25',commentCount:'3',likeCount:'9007199254740993'}}]},
  'open.tiktokapis.com/v2/user/info/':{data:{user:{open_id:'tt66',display_name:'work'}},error:{code:'ok'}},
  'open.tiktokapis.com/v2/video/query/':{data:{videos:[{id:'999',view_count:1,share_count:0}]},error:{code:'ok'}}
};
async function run(posts,overrides={},config=env) {
  const requests=[];
  const result=await collectInsights({format:'workposts-posts-1',posts},{env:config,now,fetcher:async(raw,opts)=>{
    requests.push([raw,opts]);
    const url=new URL(raw), key=url.host+url.pathname;
    if(overrides instanceof Error) throw overrides;
    return {ok:true,json:async()=>overrides[key]??fixtures[key]};
  }});
  return {result,requests};
}
test('all six sources, lifetime counters, JST dates, no text, cached identities, duplicate URLs',async()=>{
  const {result,requests}=await run([...Object.keys(urls).map(c=>post(c)),post('instagram',{url:urls.instagram+'?utm_source=share'})]);
  assert.equal(result.issues,undefined);
  assert.equal(result.format,'workposts-metrics-1');
  assert.deepEqual(result.reports.map(r=>r.metrics),[{views:0,saves:2},{comments:2,reposts:3,quotes:4},{views:12,likes:4},
    {impressions:123,likes:5,saves:2},{views:25,comments:3},{views:1,shares:0}]);
  for(const row of result.reports) {
    assert.equal(row.source,'native'); assert.equal(row.type,'post');
    assert.equal(row.start,'2026-12-01'); assert.equal(row.end,'2026-12-17');
  }
  assert.equal(requests.length,15);
  for(const [url,opts] of requests) {
    assert.equal(opts.redirect,'error');
    assert.match(opts.headers.Authorization,/^Bearer .+-bearer$/);
    assert.doesNotMatch(url,/bearer|invalid|private-text/);
    if(opts.body) {
      assert.ok(url.startsWith('https://open.tiktokapis.com/v2/video/query/'));
      assert.deepEqual(JSON.parse(opts.body),{filters:{video_ids:['999']}});
    } else assert.equal(opts.method,'GET');
  }
  assert.doesNotMatch(JSON.stringify(result),/private-text|bearer/);
});
test('wrong owner, private or missing post, unavailable metrics are not zero',async()=>{
  const {result}=await run(Object.keys(urls).map(c=>post(c)),{
    'graph.instagram.com/v27.0/123/insights':{data:[]},
    'graph.threads.com/v1.0/22/threads':{data:[]},
    'graph.facebook.com/v27.0/me':{id:'33',name:'Work',is_published:false},
    'api.x.com/2/tweets/4567':{data:{id:'4567',author_id:'99',public_metrics:{like_count:4}}},
    'www.googleapis.com/youtube/v3/videos':{items:[{id:'ABC12345678',snippet:{channelId:'UC55'},status:{privacyStatus:'private'},statistics:{viewCount:'4'}}]},
    'open.tiktokapis.com/v2/video/query/':{data:{videos:[{id:'99',view_count:5}]},error:{code:'ok'}}
  });
  assert.equal(result.issues.length,6); assert.deepEqual(result.reports,[]);
});
test('untrusted input and missing settings make no requests',async()=>{
  const {result,requests}=await run([post('x',{url:'https://x.com.example.com/a/status/1'}),post('youtube',{publishedAt:'2030-01-01'}),
    post('tiktok',{account:'ig-bearer'}),post('__proto__'),post('linkedin'),post('x',{url:urls.x+'?token=123'})]);
  assert.equal(requests.length,0); assert.equal(result.issues.length,6);
  assert.equal((await run([post('x')],{},{})).requests.length,0);
  await assert.rejects(()=>collectInsights({format:'wrong'}));
});
test('identity mismatch, aliases, provider ID and errors',async()=>{
  assert.equal((await run([post('x',{account:'別名'})])).requests.length,1);
  assert.equal((await run([post('x',{account:'別名'})],{},{...env,X_REPORT_ACCOUNT:'別名'})).result.reports.length,1);
  for(const owner of ['11','21']) {
    const {result}=await run([post('instagram',{providerId:'123'})],{
      'graph.instagram.com/v27.0/123':{id:'123',permalink:urls.instagram,owner:{id:owner}}});
    assert.equal(result.reports.length,owner==='11'?1:0);
  }
  const {result}=await run([post('x')],new Error('x-bearer'));
  assert.doesNotMatch(JSON.stringify(result),/bearer/);
  assert.equal(result.issues.length,1);
});

const linkedEnv={LINKEDIN_MEMBER_ID:'A_bC',LINKEDIN_TOKEN:'li-bearer'};
function linkedPost(urn,changes={}) {
  return post('linkedin',{providerId:urn,account:'Work',url:'https://www.linkedin.com/feed/update/'+urn+'/',...changes});
}
test('LinkedIn member totals use an exact share or ugcPost URN and native Rest.li entity syntax',async()=>{
  for(const [kind,urn] of [['share','urn:li:share:5678'],['ugc','urn:li:ugcPost:111']]) {
    const input=linkedPost(urn);
    if(kind==='ugc') input.url=input.url.replaceAll('urn:li:ugcPost:','urn%3Ali%3AugcPost%3A');
    const requests=[];
    const result=await collectInsights({format:'workposts-posts-1',posts:[input]},{env:linkedEnv,now,fetcher:async(raw,opts)=>{
      requests.push([raw,opts]);
      if(raw==='https://api.linkedin.com/v2/userinfo') return {ok:true,json:async()=>({sub:'A_bC',name:'Work'})};
      const metric=new URL(raw).searchParams.get('queryType');
      return {ok:true,json:async()=>({elements:[{count:metric==='RESHARE'?0:7,targetEntity:{[kind]:urn},
        metricType:{'com.linkedin.adsexternalapi.memberanalytics.v1.CreatorPostAnalyticsMetricTypeV1':metric}}]})};
    }});
    assert.equal(result.issues,undefined);
    assert.deepEqual(result.reports[0].metrics,{impressions:7,reach:7,reactions:7,reposts:0,comments:7,saves:7,clicks:7});
    assert.equal(requests.length,8);
    for(const [url,opts] of requests.slice(1)) {
      assert.equal(opts.headers['Linkedin-Version'],'202606');
      assert.equal(opts.headers['X-Restli-Protocol-Version'],'2.0.0');
      assert.equal(opts.headers.Authorization,'Bearer li-bearer');
      assert.equal(opts.method,'GET');
      assert.ok(url.startsWith('https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=entity&entity=('+kind+':'+encodeURIComponent(urn)+')'));
      assert.ok(url.endsWith('&aggregation=TOTAL'));
    }
  }
});
test('LinkedIn rejects activity links, missing IDs, wrong accounts and unrelated analytics',async()=>{
  const urn='urn:li:share:123';
  const posts=[linkedPost('urn:li:activity:123'),linkedPost(urn,{providerId:'urn:li:ugcPost:123'}),linkedPost(urn,{providerId:undefined})];
  const invalid=await run(posts,{},linkedEnv);
  assert.equal(invalid.requests.length,0); assert.equal(invalid.result.issues.length,3);
  for(const [sub,target] of [['bad',urn],['A_bC','urn:li:share:125']]) {
    const {result,requests}=await run([linkedPost(urn)],{
      'api.linkedin.com/v2/userinfo':{sub,name:'Work'},
      'api.linkedin.com/rest/memberCreatorPostAnalytics':{elements:[{metricType:'IMPRESSION',targetEntity:target,count:14}]}
    },linkedEnv);
    assert.equal(requests.length,sub==='bad'?1:2);
    assert.equal(result.reports.length,0); assert.equal(result.issues.length,1);
  }
});

// Node 24. Read-only lifetime counters. Neither post text nor login details are exported.
import {existsSync, lstatSync, readFileSync, writeFileSync} from 'node:fs';

const platforms = {
  facebook: ['FB_PAGE_ID','FB_PAGE_TOKEN','graph.facebook.com'],
  instagram: ['IG_USER_ID','IG_TOKEN','graph.instagram.com'],
  threads: ['THREADS_USER_ID','THREADS_TOKEN','graph.threads.com'],
  linkedin: ['LINKEDIN_MEMBER_ID','LINKEDIN_TOKEN','api.linkedin.com'],
  x: ['X_USER_ID','X_TOKEN','api.x.com'],
  youtube: ['YT_CHANNEL_ID','YT_TOKEN','www.googleapis.com'],
  tiktok: ['TIKTOK_OPEN_ID','TIKTOK_TOKEN','open.tiktokapis.com']
};
const meta = {
  facebook: ['id,name,is_published','published_posts','permalink_url',{post_media_view:'views',post_reactions_like_total:'likes'}],
  instagram: ['user_id,username,account_type','media','permalink',{views:'views',reach:'reach',likes:'likes',comments:'comments',saved:'saves',shares:'shares'}],
  threads: ['id,username','threads','permalink',{views:'views',likes:'likes',replies:'comments',reposts:'reposts',quotes:'quotes',shares:'shares'}]
};
class Issue extends Error {}
function check(pass,reason='認証先または投稿の所有者を照合できません。') {
  if (!pass) throw new Issue(reason);
}
function dayJST(time) { return new Date(time + 9*3600000).toISOString().slice(0,10); }
function postKey(channel,raw) {
  let u;
  try { u=new URL(raw); } catch { return ''; }
  if(u.protocol!=='https:' || u.username || u.password || u.port) return '';
  const host=u.hostname.replace(/^(?:www|m|mobile)\./,''), path=u.pathname.replace(/\/$/,'');
  const query=k=>u.searchParams.get(k)??'';
  if(channel==='instagram' && host==='instagram.com')
    return path.match(/^\/(?:[\w.]+\/)?(?:p|reel|tv)\/([\w-]+)$/)?.[1];
  if(channel==='threads' && ['threads.net','threads.com'].includes(host))
    return path.match(/^\/@[\w.]+\/post\/([\w-]+)$/)?.[1];
  if(channel==='facebook' && host==='facebook.com') {
    if(/^\/(?:[\w.]+\/(?:posts|videos)|reel)\/[\w-]+$/.test(path)) return path;
    if(['/story.php','/permalink.php'].includes(path) && /^[\w-]+$/.test(query('story_fbid')) && /^\d+$/.test(query('id')))
      return query('id')+'_'+query('story_fbid');
    if(path==='/watch' && /^\d+$/.test(query('v'))) return 'v'+query('v');
  }
  if(channel==='x' && ['x.com','twitter.com'].includes(host))
    return path.match(/^\/(?:\w+|i\/web)\/status\/(\d{1,30})(?:\/(?:photo|video)\/\d+)?$/)?.[1];
  if(channel==='linkedin' && host==='linkedin.com')
    return path.replace(/%3a/ig,':').match(/^\/feed\/update\/(urn:li:(?:share|ugcPost):\d{1,30})$/)?.[1];
  if(channel==='youtube' && ['youtube.com','youtu.be'].includes(host)) {
    const id=host==='youtu.be'?path.slice(1):path==='/watch'?query('v'):path.match(/^\/(?:shorts|live)\/([\w-]+)$/)?.[1];
    return id && /^[\w-]{11}$/.test(id)?id:'';
  }
  if(channel==='tiktok' && host==='tiktok.com') return path.match(/^\/@[\w.]+\/video\/(\d{1,30})$/)?.[1];
  return '';
}
function counters(data,map) {
  const out={};
  for(const [k,name] of Object.entries(map)) {
    let n=data?.[k];
    if(typeof n==='string' && /^\d+$/.test(n)) n=Number(n);
    if(Number.isSafeInteger(n) && n>=0) out[name]=n;
  }
  return out;
}
async function connect(channel,env,fetcher) {
  const [idKey,tokenKey,host]=platforms[channel], id=env[idKey], token=env[tokenKey];
  check(id && token,idKey+' / '+tokenKey+' が未設定です。');
  check(typeof id==='string' && (['youtube','tiktok','linkedin'].includes(channel)?/^[\w.-]{1,160}$/:/^\d{1,40}$/).test(id)
    && typeof token==='string' && /^[\x21-\x7e]+$/.test(token),'認証設定を確認してください。');
  async function api(path,params,body,headers={}) {
    const url=new URL(path,'https://'+host);
    check(url.origin==='https://'+host);
    url.search=typeof params==='string'?params:new URLSearchParams(params);
    const res=await fetcher(url.href,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,
      ...headers,...(body?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(12000),
      ...(body?{body:JSON.stringify(body)}:{})});
    check(res.ok,res.status===429?'API の利用上限に達しました。':'API が応答を拒否しました。権限・対象投稿を確認してください。');
    const json=await res.json();
    check(json && !json.errors?.length && (channel==='tiktok'?json.error?.code==='ok':!json.error),'API の応答を確認できません。');
    return json;
  }
  function session(names,read) {
    const labelKey=tokenKey.replace(/_TOKEN$/,'_REPORT_ACCOUNT');
    const normalize=s=>s.trim().replace(/^@/,'').toLowerCase();
    const labels=(env[labelKey]?[env[labelKey]]:names).filter(n=>typeof n==='string' && n.trim()).map(normalize);
    return (post,key)=>{
      check(labels.includes(normalize(post.account)),'アカウント名が一致しません。別名の場合は '+labelKey+' を確認してください。');
      return read(post,key);
    };
  }
  if(Object.hasOwn(meta,channel)) {
    const [fields,edge,link,map]=meta[channel], fb=channel==='facebook', ig=channel==='instagram';
    const version=channel==='threads'?(env.THREADS_VERSION??'v1.0'):(env.META_VERSION??'v27.0');
    check(/^v\d{1,3}\.\d{1,2}$/.test(version));
    const graph=(path,params)=>api('/'+version+'/'+path,params);
    const me=await graph('me',{fields});
    check((ig?me.user_id:me.id)===id && (!fb || me.is_published===true) &&
      (!ig || ['BUSINESS','MEDIA_CREATOR'].includes(me.account_type?.toUpperCase())));
    let recent;
    return session([fb?me.name:me.username],async(post,key)=>{
      let nativeId=post.providerId;
      const valid=k=>typeof k==='string' && (fb?/^\d{1,40}_\d{1,40}$/:/^\d{1,40}$/).test(k);
      if(nativeId) {
        check(valid(nativeId),'投稿 ID の形式が違います。');
        const owner=fb?'from':'owner';
        const item=await graph(nativeId,{fields:'id,'+link+','+owner});
        check(item.id===nativeId && item[owner]?.id===id && postKey(channel,item[link])===key);
      } else {
        recent??=graph(id+'/'+edge,{fields:'id,'+link,limit:'50'});
        const item=(await recent).data?.find(row=>postKey(channel,row[link])===key);
        check(valid(item?.id),'直近の投稿一覧に URL がありません。投稿 ID と URL を確認してください。');
        nativeId=item.id;
      }
      if(fb) check(nativeId.startsWith(id+'_'));
      const json=await graph(nativeId+'/insights',{metric:Object.keys(map).join(',')});
      const values={};
      for(const row of json.data??[]) {
        if(Object.hasOwn(map,row.name) && row.period==='lifetime' && row.values?.length===1)
          values[row.name]=row.values[0].value;
      }
      return counters(values,map);
    });
  }
  if(channel==='x') {
    const {data:me}=await api('/2/users/me',{'user.fields':'protected,username'});
    check(me?.id===id && me.protected===false);
    return session([me.username],async(_,key)=>{
      const {data}=await api('/2/tweets/'+key,{'tweet.fields':'author_id,public_metrics'});
      check(data?.id===key && data.author_id===id);
      return counters(data.public_metrics,{impression_count:'impressions',like_count:'likes',reply_count:'comments',
        quote_count:'quotes',retweet_count:'reposts',bookmark_count:'saves'});
    });
  }
  if(channel==='linkedin') {
    const version=env.LINKEDIN_VERSION??'202606';
    check(/^20\d\d(?:0[1-9]|1[012])$/.test(version),'LINKEDIN_VERSION は YYYYMM で指定してください。');
    const me=await api('/v2/userinfo',{});
    check(me.sub===id);
    const headers={'Linkedin-Version':version,'X-Restli-Protocol-Version':'2.0.0','Content-Type':'application/json'};
    const map={IMPRESSION:'impressions',MEMBERS_REACHED:'reach',REACTION:'reactions',RESHARE:'reposts',COMMENT:'comments',POST_SAVE:'saves',LINK_CLICKS:'clicks'};
    return session([me.name],async(_,key)=>{
      const kind=key.startsWith('urn:li:share:')?'share':'ugc';
      // Rest.li requires literal delimiters around the escaped URN.
      const entity='('+kind+':'+encodeURIComponent(key)+')', values={};
      for(const metric of Object.keys(map)) {
        const json=await api('/rest/memberCreatorPostAnalytics',
          'q=entity&entity='+entity+'&queryType='+metric+'&aggregation=TOTAL',undefined,headers);
        check(Array.isArray(json.elements) && json.elements.length<=1);
        const row=json.elements[0];
        if(!row) continue;
        const target=typeof row.targetEntity==='string'?row.targetEntity:row.targetEntity?.[kind];
        const type=typeof row.metricType==='string'?row.metricType:
          row.metricType?.['com.linkedin.adsexternalapi.memberanalytics.v1.CreatorPostAnalyticsMetricTypeV1'];
        check(target===key && type===metric && row.dateRange==null,'LinkedIn の対象投稿、指標または集計期間が一致しません。');
        values[metric]=row.count;
      }
      return counters(values,map);
    });
  }
  if(channel==='youtube') {
    const channels=await api('/youtube/v3/channels',{mine:'true',part:'id,snippet'});
    const me=channels.items?.find(row=>row.id===id);
    check(me);
    return session([me.snippet?.customUrl,me.snippet?.title],async(_,key)=>{
      const data=await api('/youtube/v3/videos',{id:key,part:'snippet,statistics,status'});
      const item=data.items?.find(row=>row.id===key);
      check(item?.snippet?.channelId===id && item.status?.privacyStatus==='public');
      return counters(item.statistics,{viewCount:'views',likeCount:'likes',commentCount:'comments'});
    });
  }
  const me=await api('/v2/user/info/',{fields:'open_id,display_name'});
  check(me.data?.user?.open_id===id);
  return session([me.data.user.display_name],async(_,key)=>{
    const result=await api('/v2/video/query/',{fields:'id,view_count,like_count,share_count,comment_count'},
      {filters:{video_ids:[key]}});
    const video=result.data?.videos?.find(row=>row.id===key);
    check(video);
    return counters(video,{view_count:'views',like_count:'likes',share_count:'shares',comment_count:'comments'});
  });
}

export async function collectInsights(input,{env=process.env,fetcher=fetch,now=new Date()}={}) {
  check(input?.format==='workposts-posts-1' && Array.isArray(input.posts),'公開記録の形式を確認してください。');
  const end=dayJST(+now), reports=[], issues=[], sessions=new Map(), seen=new Set();
  const secrets=Object.entries(env).filter(([k,v])=>/(?:TOKEN|PASSWORD|SECRET|API_KEY)$/.test(k)&&v).map(([,v])=>v);
  for(const [index,post] of input.posts.entries()) {
    const channel=post?.channel;
    try {
      check(typeof channel==='string' && Object.hasOwn(platforms,channel),'この媒体は自動取得の対象外です。');
      const {account,url,publishedAt}=post;
      check(typeof account==='string' && account.trim() && account.length<=180 && !/[\p{Cc}\p{Cf}<>]/u.test(account) &&
          typeof url==='string' && url.length<=2048 && !/[\s\\<>]/.test(url) && !/(?:token|password|secret|api_key)=/i.test(url) &&
          !secrets.some(s=>account.includes(s)||url.includes(s)),'アカウント名と公開 URL を確認してください。');
      const key=postKey(channel,url);
      if(channel==='linkedin') check(key && post.providerId===key,
        'LinkedIn の投稿 URL と providerId に同じ share または ugcPost の URN が必要です。');
      check(key,'公開投稿の正式な URL が必要です。');
      const time=Date.parse(publishedAt);
      check(typeof publishedAt==='string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(publishedAt)
        && Number.isFinite(time) && time<=+now && new Date(publishedAt.slice(0,10)).toISOString().slice(0,10)===publishedAt.slice(0,10),
        '公開日が不明または未来です。');
      if(seen.has(channel+'/'+key)) continue;
      if(!sessions.has(channel)) sessions.set(channel,connect(channel,env,fetcher));
      const read=await sessions.get(channel);
      const metrics=await read(post,key);
      check(Object.keys(metrics).length,'取得できる累計値がありません。');
      reports.push({source:'native',channel,account,url,type:'post',periodKind:'lifetime',origin:'api',coverage:'reported',start:dayJST(time),end,metrics});
      seen.add(channel+'/'+key);
    } catch(error) {
      const tag=typeof channel==='string' && Object.hasOwn(platforms,channel)?' '+channel:'';
      issues.push('#'+(index+1)+tag+'　'+(error instanceof Issue?error.message:'通信または応答の確認に失敗しました。'));
    }
  }
  return {format:'workposts-metrics-1',reports,...(issues.length?{issues}:{})};
}

if(import.meta.main) {
  try {
    const args=process.argv.slice(2), [input,flag,out]=args;
    check(args.length===3 && flag==='--out' && /\.json$/i.test(input) && /\.json$/i.test(out) &&
      !existsSync(out) && lstatSync(input).isFile(),'使い方　node --env-file=.env insights.mjs posts.json --out metrics.json　出力には新しいファイル名を指定してください。');
    const data=await collectInsights(JSON.parse(readFileSync(input,'utf8')));
    writeFileSync(out,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
    console.log('取得 '+data.reports.length+'件　要確認 '+(data.issues?.length??0)+'件');
    if(data.issues) process.exitCode=2;
  } catch(error) {
    console.error(error instanceof Issue?error.message:'公開記録の読み込みまたは結果の保存に失敗しました。');
    process.exitCode=1;
  }
}

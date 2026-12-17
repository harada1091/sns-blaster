// Node.js 24. Read-only Google Search Console platform properties.
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {readFile,writeFile,lstat} from 'node:fs/promises';
import {once} from 'node:events';
import {wpRDaily} from './src/report.mjs';

const API='https://www.googleapis.com/webmasters/v3/sites';
const scope='https://www.googleapis.com/auth/webmasters.readonly';
const channels=['instagram','tiktok','x','youtube'];
const prefix='sc-creator-profile:';
const fail=()=>{throw new Error('Google のデータを確認できません。')};
const safeText=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);
const isSite=s=>safeText(s,1024)&&s.startsWith(prefix)&&s.length>prefix.length&&!/[\s?#\\]/.test(s);
const day=86400000;
function validDate(s){
  return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
export function period(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const today=Date.UTC(+parts.year,+parts.month-1,+parts.day);
  const ago=n=>new Date(today-n*day).toISOString().slice(0,10);
  return {start:ago(30),end:ago(3)};
}
function validateRange({start,end,property}){
  if(!validDate(start)||!validDate(end)||start>end||(property!==undefined&&!isSite(property)))fail();
}
function metrics(row,type) {
  if(![row?.clicks,row?.impressions].every(n=>Number.isSafeInteger(n)&&n>=0))fail();
  const out={clicks:row.clicks,impressions:row.impressions};
  if(type==='web'&&Number.isFinite(row.position)&&row.position>0)out.position=row.position;
  return out;
}
async function fetchJson(fetcher,url,options){
  const res=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(25000)});
  if(!res.ok)fail();
  const data=await res.json();
  if(!data||typeof data!=='object'||Array.isArray(data)||data.error)fail();
  return data;
}
export async function collectGsc({token,start,end,property,all=false,ai=false,fetcher=fetch}){
  validateRange({start,end,property});
  if(!safeText(token,8192)||/\s/.test(token))fail();
  const headers={Authorization:'Bearer '+token};
  const data=await fetchJson(fetcher,API,{method:'GET',headers});
  const sites=data.siteEntry??[];
  if(!Array.isArray(sites))fail();
  const reports=[],issues=[],seen=new Set();
  for(const site of sites){
    const id=site?.siteUrl, channel=site?.platformProperty?.platform;
    if(!isSite(id)||!channels.includes(channel)||seen.has(id)||(property&&property!==id)||
       !['siteOwner','siteFullUser','siteRestrictedUser'].includes(site.permissionLevel))continue;
    seen.add(id);
    const handle=site.platformProperty.handle;
    const account=safeText(handle,180)?handle.trim():id.slice(prefix.length);
    const url=API+'/'+encodeURIComponent(id)+'/searchAnalytics/query';
    const types=all?['web','discover','googleNews']:['web'];
    if(ai)types.push('webAi','webMultimodal','webMultimodalAi','discoverAi');
    for(const type of types){
      const title=channel+' '+account+' / '+type+'　';
      async function query(dimension){
        const rowLimit=dimension==='date'?Math.min(10000,1+(Date.parse(end)-Date.parse(start))/day):dimension?25:1;
        const body={startDate:start,endDate:end,type:type.replace(/Ai$/,''),rowLimit};
        if(type.endsWith('Ai'))body.scope='generativeAi';
        if(dimension)body.dimensions=[dimension];
        const result=await fetchJson(fetcher,url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
        if(result.rows!==undefined&&!Array.isArray(result.rows))fail();
        return result.rows??[];
      }
      let summary;
      try{
        const rows=await query();
        if(!rows.length){issues.push(title+'該当期間のデータなし');continue}
        if(rows.length!==1||rows[0].keys?.length)fail();
        summary=metrics(rows[0],type);
      }catch{issues.push(title+'集計を取得できませんでした。');continue}
      const report={source:'gsc',channel,account,property:id,start,end,type,metrics:summary};
      try{
        const rows=await query('date');
        const daily=wpRDaily(rows.map(row=>{
          if(!Array.isArray(row?.keys)||row.keys.length!==1)fail();
          return {date:row.keys[0],...metrics(row,type)};
        }),report);
        if(daily.length)report.daily=daily;
      }catch{issues.push(title+'日別の内訳を取得できませんでした。')}
      for(const d of type==='web'?['page','query']:['page']){
        try{
          const details=[],keys=new Set();
          for(const row of (await query(d)).slice(0,25)){
            const key=row?.keys?.[0];
            if(!Array.isArray(row?.keys)||row.keys.length!==1||!safeText(key,2048))fail();
            if(keys.has(key))continue;
            if(d==='page'){
              const u=new URL(key);
              const hosts=channel==='x'?['x.com','twitter.com']:channel==='youtube'?['youtube.com','youtu.be']:[channel+'.com'];
              if(u.protocol!=='https:'||u.username||u.password||u.port||!hosts.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))continue;
            }
            keys.add(key);details.push({key,...metrics(row,type)});
          }
          if(details.length)report[d==='page'?'pages':'queries']=details;
        }catch{issues.push(title+(d==='page'?'ページ別':'検索語別')+'の内訳を取得できませんでした。')}
      }
      reports.push(report);
    }
  }
  if(!seen.size)issues.push('対象の確認済み SNS プロパティがありません。');
  const result={format:'workposts-metrics-1',reports,issues};
  if(token.length>=8&&JSON.stringify(result).includes(token))fail();
  return result;
}

// Only the browser receives the authorization request. Tokens stay in memory.
async function desktopToken(file){
  const {installed:app}=JSON.parse(await readFile(file,'utf8'));
  if(!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(app?.client_id))fail();
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url');
  const server=createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port, redirect_uri='http://'+host+'/';
  let timer;
  try{
    const params=new URLSearchParams({client_id:app.client_id,scope,redirect_uri,response_type:'code',state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
    const code=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error()),180000);
      server.on('request',(req,res)=>{
        res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Referrer-Policy','no-referrer');
        const u=URL.parse(req.url,redirect_uri);
        if(req.method!=='GET'||req.headers.host!==host||u?.origin!==new URL(redirect_uri).origin||u.pathname!=='/'||u.searchParams.get('state')!==state){
          res.writeHead(400);res.end('無効なリクエストです。');return;
        }
        const code=u.searchParams.get('code');
        res.end('実行中のターミナルに戻ってください。');
        if(!code||u.searchParams.has('error'))reject(new Error());else resolve(code);
      });
      console.log('同じPCのブラウザでGoogleの読み取り許可を確認してください。\nhttps://accounts.google.com/o/oauth2/v2/auth?'+params);
    });
    const body=new URLSearchParams({client_id:app.client_id,code,code_verifier:verifier,grant_type:'authorization_code',redirect_uri});
    if(app.client_secret)body.set('client_secret',app.client_secret);
    const data=await fetchJson(fetch,'https://oauth2.googleapis.com/token',{method:'POST',body});
    if(data.token_type?.toLowerCase()!=='bearer'||!data.scope?.split(' ').includes(scope))fail();
    return data.access_token;
  }finally{clearTimeout(timer);server.close();server.closeAllConnections()}
}

export async function runGsc(argv,env=process.env,fetcher=fetch){
  const opts={},flags=new Set();
  for(let i=0;i<argv.length;i++){
    const key=argv[i];
    if(flags.has(key))fail();flags.add(key);
    if(key==='--ai'){opts.ai=true;continue}
    if(key==='--all'){opts.all=true;continue}
    if(!['--out','--start','--end','--property'].includes(key)||!argv[i+1]||argv[i+1].startsWith('--'))fail();
    opts[key.slice(2)]=argv[++i];
  }
  if(!opts.out||!!opts.start!==!!opts.end)fail();
  if(!opts.start)Object.assign(opts,period());
  validateRange(opts);
  if(await lstat(opts.out).catch(e=>{if(e.code!=='ENOENT')throw e;return null}))fail();
  const token=env.GSC_ACCESS_TOKEN||(env.GSC_CLIENT_JSON&&await desktopToken(env.GSC_CLIENT_JSON));
  const result=await collectGsc({...opts,token,fetcher});
  if(result.reports.length)await writeFile(opts.out,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
  return result;
}
if(import.meta.main){
  try{
    const {reports,issues}=await runGsc(process.argv.slice(2));
    if(reports.length)console.log('GSCの集計を'+reports.length+'件保存しました。内訳の注意事項は'+issues.length+'件です。');
    else{console.error('取得できたレポートがありません。対象のSNSプロパティ・権限・期間を確認してください。');process.exitCode=2}
  }catch{console.error('GSCを取得できません。発行元、認証、APIの有効化、引数、出力先の重複をご確認ください。');process.exitCode=1}
}

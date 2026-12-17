// Read-only identity checks. No publishing functions are imported or called.
import { existsSync, writeFileSync } from 'node:fs';

const connections = [
  ['facebook', 'FB_PAGE_ID', 'FB_PAGE_TOKEN', 'graph.facebook.com', 'id,name,is_published'],
  ['linkedin', 'BUFFER_LINKEDIN_ID', 'BUFFER_TOKEN', 'linkedin'],
  ['x', 'BUFFER_X_ID', 'BUFFER_TOKEN', 'twitter'],
  ['threads', 'THREADS_USER_ID', 'THREADS_TOKEN', 'graph.threads.com', 'id,username'],
  ['instagram', 'IG_USER_ID', 'IG_TOKEN', 'graph.instagram.com', 'user_id,username,account_type'],
  ['substack', 'BUFFER_SUBSTACK_ID', 'BUFFER_TOKEN', 'substack']
];

const identityQuery = `query AccountCheck($input: ChannelInput!) {
  channel(input: $input) { id name service isDisconnected isLocked }
}`;

function safeLabel(name, secrets) {
  if (typeof name !== 'string') return '';
  const label = name.trim();
  if (!label || label.length > 100 || /[\p{Cc}\p{Cf}<>\u2028\u2029]/u.test(label) ||
      /(?:https?:|www\.|\S@\S|bearer\s|(?:token|password|secret|key)\s*[:=])/i.test(label) ||
      secrets.some(secret => label.includes(secret))) return '';
  return label;
}

async function readJson(fetcher, url, token, body) {
  const response = await fetcher(url, {
    method:body ? 'POST' : 'GET',
    headers:{Authorization:'Bearer '+token,...(body ? {'Content-Type':'application/json'} : {})},
    redirect:'error', signal:AbortSignal.timeout(12000),
    ...(body ? {body:JSON.stringify(body)} : {})
  });
  if (!response.ok) throw new Error();
  const data = await response.json();
  if (!data || typeof data !== 'object' || data.error || data.errors?.length) throw new Error();
  return data;
}

async function metaName(channel, host, fields, id, token, env, fetcher) {
  const version = channel==='threads' ? (env.THREADS_VERSION ?? 'v1.0') : (env.META_VERSION ?? 'v27.0');
  if (typeof version !== 'string' || !/^v\d{1,3}\.\d{1,2}$/.test(version)) return '';
  // /me binds the lookup to the presented token; never search for a public profile by ID.
  const result = await readJson(fetcher, 'https://'+host+'/'+version+'/me?fields='+fields, token);
  const actual = channel==='instagram' ? result.user_id : result.id;
  if (actual!==id || result.is_private===true || result.is_published===false) return '';
  if (channel==='facebook') return result.is_published===true ? result.name : '';
  if (channel==='instagram' && !['BUSINESS','MEDIA_CREATOR'].includes(result.account_type?.toUpperCase())) return '';
  if (typeof result.username!=='string' || !/^[a-z0-9_.]{1,80}$/i.test(result.username)) return '';
  return '@'+result.username;
}

async function bufferName(service, id, token, fetcher) {
  const data = await readJson(fetcher,'https://api.buffer.com',token,
    {query:identityQuery,variables:{input:{id}}});
  const channel = data.data?.channel;
  if (channel?.id!==id || channel.service!==service ||
      channel.isDisconnected!==false || channel.isLocked!==false) return '';
  return channel.name;
}

// A verified destination is a successful identity lookup, never authorization to post.
export async function checkAccounts(env, {
  fetcher=fetch, bufferAvailable=existsSync(new URL('./src/buffer.mjs',import.meta.url))
}={}) {
  const secrets = [...new Set([...connections.map(c=>env[c[2]]),env.OPENAI_API_KEY]
    .filter(s=>typeof s==='string' && s.trim().length))];
  const accounts = await Promise.all(connections.map(async ([channel,idKey,tokenKey,host,fields])=>{
    const buffer = tokenKey==='BUFFER_TOKEN', provider = buffer?'buffer':'meta';
    const empty = state=>({channel, accountId:'',label:'',state,provider});
    const token = env[tokenKey], id = env[idKey];
    if ((buffer && !bufferAvailable) || !id || !token) return empty('missing');
    const pattern = buffer ? /^[a-z0-9_:-]{1,150}$/i : /^\d{1,40}$/;
    if (typeof id!=='string' || !pattern.test(id) || secrets.some(s=>id.includes(s)) ||
        typeof token!=='string' || !/^[\x21-\x7e]+$/.test(token)) return empty('error');
    try {
      const name = buffer
        ? await bufferName(host,id,token,fetcher)
        : await metaName(channel,host,fields,id,token,env,fetcher);
      const label = safeLabel(name,secrets);
      if (label) return {channel,accountId:id,label,state:'verified',provider};
    } catch { /* Omit all network and API details, including tokens echoed in errors. */ }
    return empty('error');
  }));
  return {format:'workposts-accounts-1',checkedAt:new Date().toISOString(),accounts};
}

async function run(args) {
  if (args.length!==2 || args[0]!=='--out' || !args[1] || !/\.json$/i.test(args[1])) {
    console.error('使い方　node --env-file=.env accounts.mjs --out accounts.json');
    process.exitCode=1;
    return;
  }
  if (existsSync(args[1])) throw new Error();
  const data = await checkAccounts(process.env);
  writeFileSync(args[1],JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  const count = state=>data.accounts.filter(a=>a.state===state).length;
  console.log('ID照合済み '+count('verified')+'件　未設定 '+count('missing')+'件　要確認 '+count('error')+'件');
  if (count('error')) process.exitCode=2;
}
if (import.meta.main) {
  run(process.argv.slice(2)).catch(()=>{
    console.error('確認結果を保存できません。書き込める新しいJSONファイル名を指定してください。');
    process.exitCode=1;
  });
}

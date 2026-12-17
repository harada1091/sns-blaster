// Server-side Meta delivery. Only an approved, public destination and an
// immutable, public image URL should reach this module. It never retries POSTs.
// https://developers.facebook.com/documentation/pages-api/posts
// https://developers.facebook.com/documentation/instagram-platform/content-publishing
// https://developers.facebook.com/documentation/threads/posts
const sources = {
  facebook:  ['graph.facebook.com', 'FB_PAGE_ID', 'FB_PAGE_TOKEN', ['facebook.com', 'www.facebook.com', 'm.facebook.com']],
  instagram: ['graph.instagram.com', 'IG_USER_ID', 'IG_TOKEN', ['instagram.com', 'www.instagram.com']],
  threads:   ['graph.threads.com', 'THREADS_USER_ID', 'THREADS_TOKEN', ['threads.com', 'www.threads.com', 'threads.net', 'www.threads.net']],
};
const numeric = id => typeof id === 'string' && /^\d{1,40}$/.test(id);
const validId = (channel, id) => numeric(id) || (channel === 'facebook' &&
  typeof id === 'string' && /^\d{1,40}_\d{1,40}$/.test(id));
const failed = error => ({state:'failed', error});
const unknown = (error, providerId) => ({state:'unknown', error, ...(providerId ? {providerId} : {})});

function https(value, allowedHosts) {
  if (typeof value !== 'string' || !/^https:\/\//.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const u = new URL(value);
    return !u.username && !u.password && !u.port && !u.hash &&
      (!allowedHosts || (allowedHosts.includes(u.hostname) && u.pathname !== '/' &&
         !u.searchParams.has('access_token')));
  } catch { return false; }
}
function configuration(channel, p, env) {
  if (!Object.hasOwn(sources, channel) || !p || !env) return null;
  const [host, idKey, key, links] = sources[channel];
  const id = env[idKey], token = env[key];
  const v = channel === 'threads' ? env.THREADS_VERSION ?? 'v1.0' : env.META_VERSION ?? 'v27.0';
  if (!numeric(id) || typeof token !== 'string' || !token || /\s/.test(token) ||
      typeof v !== 'string' || !/^v\d{1,3}\.\d{1,2}$/.test(v)) return null;
  if (typeof p.text !== 'string' || (p.alt != null && typeof p.alt !== 'string') ||
      (p.imageUrl != null && !https(p.imageUrl)) || (!p.imageUrl && (p.alt || !p.text.trim())) ||
      (channel === 'instagram' && (!p.imageUrl || !/\.jpe?g$/i.test(new URL(p.imageUrl).pathname))) ||
      (channel === 'threads' && [...p.text].length > 500))
    return null;
  return {channel,id,token,links,base:'https://'+host+'/'+v+'/'};
}

// Do not forward Meta errors, response contents, URL parameters, or credentials
// to logs/UI. Timeouts and redirects after the publish call are ambiguous.
async function request(c, fetcher, path, params, post=false) {
  const url = new URL(c.base + path);
  const form = new URLSearchParams(params);
  if (!post) url.search = form.toString();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12000);
  try {
    const response = await fetcher(url.href, {
      method:post?'POST':'GET', redirect:'error', signal:abort.signal,
      headers:{ Authorization:'Bearer '+c.token, ...(post ? {'Content-Type':'application/x-www-form-urlencoded'} : {}) },
      ...(post ? {body:form.toString()} : {})
    });
    if (!response.ok) throw new Error();
    const body = await response.json();
    if (!body || body.error || typeof body !== 'object') throw new Error();
    return body;
  } finally { clearTimeout(timer); }
}

async function verify(c, p, id, fetcher, photoId) {
  const mismatch = () => unknown('投稿先・本文・画像・公開範囲のいずれかを確認できません。',id);
  const fb = c.channel === 'facebook', ig = c.channel === 'instagram';
  const fields = fb
    ? 'id,from,message,is_published,is_hidden,privacy,targeting,permalink_url,attachments{media_type,target}'
    : 'id,owner,permalink,media_type,media_url,alt_text,' + (ig ? 'caption' : 'text,is_quote_post,gif_url');
  const post = await request(c,fetcher,id,{fields});
  const link = fb ? post.permalink_url : post.permalink;
  const owner = fb ? post.from?.id : (post.owner?.id ?? post.owner);
  const text = fb ? post.message : ig ? post.caption : post.text;
  if (post.id !== id || !https(link,c.links) || owner !== c.id ||
      (text ?? '') !== p.text || post.is_private === true) return mismatch();
  if (fb) {
    if (post.is_published !== true || post.is_hidden !== false ||
        !['EVERYONE','PUBLIC'].includes(post.privacy?.value) ||
        (post.targeting && Object.keys(post.targeting).length)) return mismatch();
    const files = post.attachments?.data ?? [];
    if (!Array.isArray(files) || files.length !== (p.imageUrl ? 1 : 0)) return mismatch();
    if (p.imageUrl) {
      const attachment = files[0], pid = attachment?.target?.id;
      if (!numeric(pid) || (photoId && photoId !== pid) || attachment.media_type !== 'photo') return mismatch();
      if (p.alt) {
        const photo = await request(c,fetcher,pid,{fields:'id,alt_text'});
        if (photo.id !== pid || photo.alt_text !== p.alt) return mismatch();
      }
    }
  } else {
    if (post.is_quote_post || post.gif_url || post.media_type !== (p.imageUrl ? 'IMAGE' : 'TEXT_POST')) return mismatch();
    if (p.imageUrl ? (!https(post.media_url) || (p.alt && p.alt !== post.alt_text)) : !!post.media_url)
      return mismatch();
  }
  return {state:'published',providerId:id,url:link};
}

// Read-only reconciliation. A missing token or permission after a write is not
// evidence of failure. Never turn that uncertainty into another write.
export async function checkMeta(channel, payload, providerId, env, fetcher=fetch) {
  const c = configuration(channel,payload,env);
  if (!validId(channel,providerId)) return unknown('投稿IDを確認してください。');
  if (!c) return unknown('接続設定または原稿を確認してください。',providerId);
  try { return await verify(c,payload,providerId,fetcher); }
  catch { return unknown('投稿の取得に失敗しました。再送せず公開状況を確認してください。',providerId); }
}

export async function publishMeta(channel, payload, env, fetcher=fetch) {
  const c = configuration(channel,payload,env);
  if (!c) return failed('接続設定、本文、画像URLを確認してください。InstagramにはJPEG画像が必要です。');
  const {text,imageUrl,alt} = payload;
  let id, photoId;
  try {
    if (channel === 'facebook') {
      const params = imageUrl
        ? {url:imageUrl,caption:text,...(alt ? {alt_text_custom:alt} : {})}
        : {message:text};
      const result = await request(c,fetcher,c.id+(imageUrl?'/photos':'/feed'),{...params,published:'true'},true);
      // A photo ID is not a Page post ID.
      id = imageUrl ? result.post_id : result.id;
      if (imageUrl) {
        photoId = result.id;
        if (!numeric(photoId)) return unknown('写真IDを確認できません。',validId(channel,id) ? id : null);
      }
    } else {
      const ig = channel === 'instagram';
      const path = c.id + (ig?'/media':'/threads');
      const params = ig
        ? {caption:text,image_url:imageUrl,cross_post_to_threads:'false'}
        : {media_type:imageUrl?'IMAGE':'TEXT',text,...(imageUrl ? {image_url:imageUrl} : {})};
      if (alt) params.alt_text = alt;
      const container = await request(c,fetcher,path,params,true);
      if (!numeric(container.id)) return unknown('投稿準備のIDを確認できません。');
      // A ready container is not a published post. Wait once if processing is
      // still in progress, then stop. There is no repeated publish attempt.
      const field = ig ? 'status_code' : 'status';
      let status = await request(c,fetcher,container.id,{fields:field});
      if (status[field] === 'IN_PROGRESS') {
        await new Promise(resolve => setTimeout(resolve,60000));
        status = await request(c,fetcher,container.id,{fields:field});
      }
      if (status.id !== container.id) return unknown('投稿準備のIDが一致しません。');
      if (['ERROR','EXPIRED'].includes(status[field])) return failed('画像等の準備に失敗しました。');
      if (status[field] !== 'FINISHED') return unknown('投稿準備が完了したか確認できません。');
      const result = await request(c,fetcher,path+'_publish',{creation_id:container.id},true);
      id = result.id;
      if (id === container.id) return unknown('公開後の投稿IDを確認できません。');
    }
    if (!validId(channel,id)) return unknown('公開後の投稿IDを確認できません。');
    return await verify(c,payload,id,fetcher,photoId);
  } catch {
    return unknown('通信結果または権限を確認できません。再送せず公開状況を確認してください。',validId(channel,id) ? id : null);
  }
}

import { writingPatterns, writingDraft } from './writing.mjs';
// ブラウザ・Worker・Node 共用。検索時だけ正規化し、共通文・指定原稿は原文を保つ。
const workRouteChannels = ['facebook', 'linkedin', 'x', 'threads', 'instagram', 'note', 'youtube', 'tiktok'];
const workRouteMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const workRouteString = (value, max = 10000) => typeof value === 'string' && value.length <= max;
const workRoutePresent = s => typeof s === 'string' && Boolean(s.trim());
const workRoutePattern = (channel,id) => ['x','note'].includes(channel) &&
  (id==='off'||writingPatterns(channel).some(p=>p.id===id));
const workRouteFold = s => s.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu,'').toLowerCase();
function workRouteSearch(s) {
  const plain = workRouteFold(s);
  if (plain.includes('%')) {
    try { return plain + '\n' + workRouteFold(decodeURIComponent(plain)); } catch { /* 本文中の % */ }
  }
  return plain;
}

// 明示したテーマにも適用する。人名・未公開情報・画像の中身は本人が別途確認する。
const workRouteSensitive = [
  /[a-z0-9_+%-]\s?@(?:[a-z0-9-]+\.)+[a-z]{2,}/,
  /(?:^|\D)(?:0|\+81[- .]?)(?:[789]0|50)[- .]?\d{4}[- .]?\d{4}(?!\d)/,
  /(?:^|\D)(?:0|\+81[- .]?)\d{1,4}[- .(]\d{1,4}[- .)]\d{4}(?!\d)/,
  /(?:tel|fax|電話|携帯|連絡先)\s*[:=]?\s*\+?\d{9,15}(?!\d)/,
  /(?:sk-[a-z0-9_-]{12,}|gh[pousr]_[a-z0-9]{16,}|github_pat_\w{16,}|xox[baprs]-[a-z0-9-]{10,}|akia[a-z0-9]{16})/,
  /(?:api[-_ ]?key|token|secret|sig(?:nature)?|password|passwd|パスワード|トークン)["']?\s*[:=]\s*\S/,
  /-----begin [a-z ]*private key-----|\bbearer\s+\S{6,}|\beyj[\w-]{7,}\.[\w-]+\.[\w-]+/,
  /https?:\/\/[^\s/]+@|https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])(?:[\s:/?#]|$)/,
  /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/
];
const workRouteRisk = value => workRouteSensitive.some((re,i) => (i!==0 || value.includes('@')) && re.test(value));
function workRouteImage(s) {
  if (!workRouteString(s, 2048) || !/^https:\/\//.test(s) || /[\s\\?#]/.test(s)) return false;
  try {
    const u = new URL(s);
    // 固定の公開用ホスト名のみ。URL先を取りに行かず、画像の所有権や公開可否は確認画面に残す。
    return !u.username && !u.password && !u.port && u.pathname !== '/' &&
      /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(u.hostname) &&
      !/\.(?:localhost|internal|invalid|local|lan|home|onion)$/.test(u.hostname);
  } catch { return false; }
}

export function validateWorkSettings(settings) {
  const words = list => Array.isArray(list) && list.length <= 300 &&
    list.every(s => workRouteString(s, 250) && workRoutePresent(workRouteFold(s)));
  if (!workRouteMap(settings) || !Array.isArray(settings.themes) || settings.themes.length > 100 ||
      !workRouteString(settings.voice) || !words(settings.blocked) || !workRouteMap(settings.accounts)) {
    throw new Error('テーマ、口調、除外語、アカウントの形式を確認してください。');
  }
  if ((settings.xPlan!==undefined && !['free','premium'].includes(settings.xPlan)) ||
      (settings.notePlan!==undefined && !['standard','premium'].includes(settings.notePlan))) {
    throw new Error('Xとnoteの利用プランを確認してください。');
  }
  const platforms=[...workRouteChannels, 'substack'];
  const safeLabel=label=>workRouteString(label,250) && !/[\r\n]/.test(label) && !workRouteRisk(workRouteSearch(label));
  for (const [key, value] of Object.entries(settings.accounts)) {
    if (!platforms.includes(key) || !safeLabel(value)) {
      throw new Error('アカウント欄には公開用の表示名かIDを指定してください。');
    }
  }
  if (settings.profiles!==undefined && !workRouteMap(settings.profiles))
    throw new Error('アカウント一覧の形式を確認してください。');
  for(const [channel,rows] of Object.entries(settings.profiles??{})){
    if(!platforms.includes(channel)||!Array.isArray(rows)||rows.length>100)
      throw new Error('媒体ごとにアカウントを100件以内で登録してください。');
    if(channel==='x' && rows.length>10)
      throw new Error('Xでは、異なる目的のアカウントを最大10件まで登録できます。');
    const kinds=channel==='facebook'?['personal','profile','page']:channel==='linkedin'?['personal','page']:
      ['personal','page','channel','profile','account'];
    const labels=new Set();
    for(const p of rows){
      if(!workRouteMap(p)||Object.keys(p).some(k=>!['label','kind','plan'].includes(k))||
        !safeLabel(p.label)||!workRoutePresent(workRouteFold(p.label))||p.label!==p.label.trim()||
        !kinds.includes(p.kind)||!['standard','free','premium'].includes(p.plan)){
        throw new Error('アカウントの表示名、種類、プランを確認してください。');
      }
      const key=workRouteFold(p.label).trim();
      if(labels.has(key))throw new Error('同じ媒体でアカウント名が重複しています。');
      labels.add(key);
    }
    if(['facebook','linkedin'].includes(channel)&&rows.filter(p=>p.kind==='personal').length>1)
      throw new Error('FacebookとLinkedInでは、個人アカウントをそれぞれ1件だけ登録できます。');
    if(channel==='facebook' && rows.filter(p=>p.kind==='profile').length>4)
      throw new Error('Facebookの追加プロフィールは4件までです。');
    if(rows.length && settings.accounts[channel] && !rows.some(p=>p.label===settings.accounts[channel]))
      throw new Error('既定の投稿先を登録済みのアカウントから選んでください。');
  }
  const seen = new Set();
  for (const t of settings.themes) {
    if (!workRouteMap(t) || !workRouteString(t.id, 150) || !workRoutePresent(t.id) || seen.has(t.id) ||
        !workRouteString(t.name, 150) || !workRoutePresent(t.name) || !workRouteString(t.brief) ||
        typeof t.enabled !== 'boolean' || !['same','per'].includes(t.mode) || !words(t.keywords) ||
        !words(t.exclude) || /[\r\n]/.test(t.id + t.name) || workRouteRisk(workRouteSearch(t.name))) {
      throw new Error('テーマの名前、識別子、条件、投稿方法を確認してください。');
    }
    seen.add(t.id);
    if (!Array.isArray(t.channels) || !t.channels.length ||
        new Set(t.channels).size !== t.channels.length || !t.channels.every(c => workRouteChannels.includes(c))) {
      throw new Error('テーマごとに投稿先を選んでください。Substackは転載専用です。');
    }
    if (t.formats !== undefined && (!workRouteMap(t.formats) ||
        Object.entries(t.formats).some(([c, format]) => !workRouteChannels.includes(c) ||
          !['daily','short','both'].includes(format)))) {
      throw new Error('媒体ごとの原稿は、日報、ひとこと、両方から選んでください。');
    }
    if(t.targets!==undefined && (!workRouteMap(t.targets)||Object.entries(t.targets).some(([channel,label])=>
      !t.channels.includes(channel)||!settings.profiles?.[channel]?.some(p=>p.label===label))))
      throw new Error('テーマごとの投稿先は、登録済みのアカウントから選んでください。');
    // A retained choice may outlive an account switch. It stays dormant for any other target.
    if(t.writing!==undefined&&(!workRouteMap(t.writing)||Object.entries(t.writing).some(([channel,pref])=>
      !workRouteMap(pref)||Object.keys(pref).some(key=>!['account','id'].includes(key))||
      !workRoutePattern(channel,pref.id)||!safeLabel(pref.account)||pref.account!==pref.account.trim()||
      (pref.account!==''&&!workRoutePresent(workRouteFold(pref.account))))))
      throw new Error('テーマごとの型とアカウントを確認してください。');
  }
  return true;
}

export function workRoute(input, settings) {
  validateWorkSettings(settings);
  const stop = reason => ({drafts:[], held:[reason]});
  if (!workRouteMap(input)) return stop('素材の形式を確認してください。');
  const {fact='', quote='', source='', alt='', imageUrl=null, common='', variants={}, themeId='', patterns={}} = input;
  if (!workRouteMap(patterns)||!Object.entries(patterns).every(([channel,id])=>
      (['x','note'].includes(channel)&&id==='auto')||workRoutePattern(channel,id))){
    return stop('X・noteの型を確認してください。');
  }
  if (!workRouteString(themeId, 150) || !workRouteMap(variants) ||
      Object.keys(variants).some(k => !workRouteChannels.includes(k)) ||
      ![fact,quote,source,alt,common].every(v=>workRouteString(v)) ||
      !Object.entries(variants).every(([c,v])=>c==='x'
        ? workRouteString(v,50000) && Array.from(v).length<=25000 : workRouteString(v))) {
    return stop('素材の形式か長さを確認してください。');
  }
  if (imageUrl !== null && !workRouteImage(imageUrl)) return stop('固定の公開HTTPS画像URLが必要です。');
  if (!imageUrl && alt.trim()) return stop('画像の説明に対応する画像がありません。');
  const copy = [fact,quote,common,...Object.values(variants)];
  if (!copy.some(workRoutePresent)) return stop('本文に使える作業記録か本人の一言がありません。');
  const fields = [...copy, source, alt].map(workRouteSearch);
  // 禁止語は画像URLにも適用。公開ホスト名をテーマ選択の根拠にはしない。
  const scan = imageUrl ? [...fields,workRouteSearch(imageUrl)] : fields;
  const contains = (words, haystack = scan) => words.some(s => {
    const word = workRouteFold(s).trim();
    return haystack.some(value => value.includes(word));
  });
  if (scan.some(workRouteRisk)) return stop('連絡先、認証情報、内部URLの可能性があります。');
  if (contains(settings.blocked)) return stop('全体の除外語に該当しました。');
  const matches = settings.themes.filter(t => t.enabled &&
    (themeId ? t.id === themeId : contains(t.keywords,fields)));
  if (!matches.length) return stop(themeId ? '指定テーマは無効か未登録です。' : '対象のテーマがありません。');
  const held = new Set();
  const themes = matches.filter(t => {
    if (!contains(t.exclude)) return true;
    held.add('「'+t.name+'」の除外語に該当しました。');
    return false;
  });
  const drafts = [];
  const both = [fact, quote].filter(workRoutePresent).join('\n');
  const shared = workRoutePresent(common) ? common : both;
  for (const channel of workRouteChannels) {
    // テーマが重なっても同じアカウントの同じ原文は一度だけ候補にする。
    const texts = new Set();
    const crossPosts = new Map();
    for (const t of themes) {
      if (!t.channels.includes(channel)) continue;
      if (channel === 'instagram' && !imageUrl) {
        held.add('Instagram用の画像がありません。');
        continue;
      }
      const defaultDaily = ['facebook','linkedin','note','youtube'].includes(channel) ||
        (['instagram','tiktok'].includes(channel) && !workRoutePresent(quote));
      const format = t.formats && Object.hasOwn(t.formats,channel)
        ? t.formats[channel] : defaultDaily ? 'daily' : 'short';
      const variant = Object.hasOwn(variants, channel) ? variants[channel] : '';
      const original = t.mode === 'same' ? shared : workRoutePresent(variant) ? variant :
        format === 'both' ? both : format === 'daily' ? fact : quote;
      if (!workRoutePresent(original)) {
        held.add(t.mode === 'same' ? '共通の本文がありません。' :
          format === 'both' ? '作業記録と本人の一言がありません。' :
          format === 'daily' ? '日報に使える作業記録がありません。' : '短文に使える本人の一言がありません。');
        continue;
      }
      const account=t.targets?.[channel] ?? settings.accounts[channel]?.trim() ?? '';
      let text=original,writing;
      const selected=Object.hasOwn(patterns,channel)?patterns[channel]:'off';
      const saved=t.writing?.[channel];
      const pattern=selected==='auto'&&saved?.account===account?saved.id:selected;
      if(t.mode==='per'&&pattern!=='off'&&!workRoutePresent(variant)){
        const result=writingDraft(channel,{fact,quote,source,original,imageUrl},pattern);
        const {id,name,guide,reason,applied}=result;
        writing={id,name,guide,reason,applied};
        if(applied)text=result.text;
        // Check the assembled draft as well as the source fields. Neither hints nor the source memo are post copy.
        if(!workRoutePresent(text)||(channel==='x'&&Array.from(text).length>25000)){
          held.add('型を使った原稿の文字数を確認してください。');
          continue;
        }
        const assembled=workRouteSearch(text);
        if(workRouteRisk(assembled)||contains(settings.blocked,[assembled])||contains(t.exclude,[assembled])){
          held.add('組み立てた原稿に除外語または非公開の情報が含まれる可能性があります。');
          continue;
        }
      }
      const key=JSON.stringify([account,text]);
      if (texts.has(key)) continue;
      if(channel==='x'){
        const similarity=workRouteFold(text).replace(/\s+/gu,' ').trim();
        if(crossPosts.has(similarity) && crossPosts.get(similarity)!==account){
          held.add('Xの複数アカウントに同じ原稿を配らないよう、2件目以降を保留しました。');
          continue;
        }
        crossPosts.set(similarity,account);
      }
      texts.add(key);
      drafts.push({channel, text, imageUrl, alt, themeId:t.id, themeName:t.name, source, account, ...(writing?{writing}:{})});
    }
  }
  return {drafts, held:[...held]};
}

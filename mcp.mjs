// Local stdio MCP. Only an explicitly configured inbox accepts drafts. No publishing.
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { capture } from './capture.mjs';
import { validateWorkSettings } from './src/routes.mjs';
import { wpMergeReports } from './src/report.mjs';
import { anSaveComparison } from './src/analytics.mjs';

const serverInfo = { name: 'sns-blaster', version: '0.6.0-alpha.2' };
const current = '2026-07-28';
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const prefix = 'io.modelcontextprotocol/';
const maxBytes = 2 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', {fatal:true});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
const fields = (properties, required = []) => ({type:'object',properties,required,additionalProperties:false});
const string = {type:'string'};
const input = fields({
  fact: {...string, description:'公開可能な作業の事実。'},
  quote: {...string, description:'本人の言葉をそのまま。'},
  source: {...string, description:'公開できる出典メモ。'},
  themeId: string, common: string, imageUrl: {type:['string','null']}, alt: string,
  variants: fields(Object.fromEntries(['x','threads','note','facebook','linkedin','instagram','youtube','tiktok']
    .map(channel => [channel,string]))),
  patterns: fields({x:string,note:string})
});
const annotations = {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false};
const suggest = {
  name:'suggest_posts', annotations,
  description:'本人が候補化を許可した素材だけを媒体別の下書きにします。送信・保存はしません。条件に合わない素材は空の下書き一覧になります。',
  inputSchema: fields({source:fields({
    format:{type:'string',const:'workposts-source-1'},
    publicOK:{type:'boolean',const:true,description:'素材の候補化に本人が同意した場合だけ true。'},
    input
  },['format','publicOK','input'])},['source'])
};
const summary = {
  name:'report_summary', annotations,
  description:'媒体・種別の記録件数と、名義・対象・対象期間が一致する組ごとの指標を返します。組の識別子は今回の応答でのみ有効です。同じ媒体・名義・開始日と終了日・集計方式・取得元・分母がそろう2投稿以上の組には、表示回数または閲覧数と保存率（%）の中央値を添えます。いいねも取得できた投稿では、保存数がいいね数を上回った件数も示します。比較対象がない投稿の保存率と実測値はsaveComparisonInsufficientに分けます。名義は伏せ、組同士は合算しません。',
  inputSchema:fields({})
};
const themes = {
  name:'list_themes', annotations,
  description:'有効な発信テーマと文体の指定を確認します。文体の指定は下書き用の資料です。',
  inputSchema:fields({})
};
const delivery = {
  name:'deliver_draft', annotations:{...annotations,readOnlyHint:false},
  description:'本人が候補化を許可した素材を下書きに変換し、指定済みの端末の受信箱へ保存します。公開・予約・承認は行いません。',
  inputSchema:suggest.inputSchema
};

function styleGuide(settings) {
  // Project only the fields meant for the writing agent. Never spread a profile.
  const hidden = [...settings.blocked,...Object.values(settings.accounts),
    ...Object.values(settings.profiles ?? {}).flat().map(p=>p.label),
    ...settings.themes.flatMap(t=>t.exclude)].filter(Boolean);
  const visible = value => {
    const text = value.normalize('NFKC').toLowerCase();
    if (hidden.some(word=>text.includes(word.normalize('NFKC').toLowerCase())) ||
        /@|(?:^|[\s:])(?:\/|~\/|[a-z]:[\\/])|\\\\|:\/\/|(?:token|password|secret|api[_-]?key)\s*[:=]/i.test(text)) return '';
    return value;
  };
  return {voice:visible(settings.voice), themes:settings.themes.filter(t=>t.enabled && visible(t.id))
    .map(t=>({id:t.id,name:visible(t.name),brief:visible(t.brief),channels:t.channels,mode:t.mode,formats:t.formats ?? {}}))};
}

// Pin the working directory in this dedicated stdio subprocess. Replacing the
// original pathname must never redirect a subsequent relative write.
const sameFile = (a,b) => a.dev === b.dev && a.ino === b.ino;
function inbox(path) {
  if (!isAbsolute(path) || path.split(/[\\/]/).includes('..') || /^[\\/]{2}/.test(path)) throw Error();
  const root = resolve(path);
  const directory = lstatSync(root,{bigint:true});
  function check() {
    for (let dir=root;;dir=dirname(dir)) {
      if (!lstatSync(dir).isDirectory() || lstatSync(join(dir,'.git'),{throwIfNoEntry:false})) throw Error();
      if (dirname(dir) === dir) break;
    }
    const stat = lstatSync(root,{bigint:true});
    if (realpathSync(root) !== root || !sameFile(stat,directory) ||
        (process.getuid && (stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o077n)))) throw Error();
  }
  check();
  process.chdir(root);
  if (!sameFile(directory,lstatSync('.',{bigint:true}))) throw Error();
  return bytes => {
    check();
    const id = createHash('sha256').update(bytes).digest('hex');
    const target = 'workposts-draft-'+id+'.json';
    const staging = '.draft-'+randomUUID()+'.tmp';
    const fd = openSync(staging,'wx',0o600);
    try {
      writeFileSync(fd,bytes);
      fsyncSync(fd);
      check();
      if (!sameFile(fstatSync(fd),lstatSync(staging))) throw Error();
      try {
        // Publish a complete file in one step without replacing an existing name.
        linkSync(staging,target);
        return 'saved';
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const stat = lstatSync(target);
        if (!stat.isFile() || stat.size !== bytes.length) throw Error();
        const existing = openSync(target,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          if (!sameFile(stat,fstatSync(existing)) || !readFileSync(existing).equals(bytes)) throw Error();
          return 'duplicate';
        } finally { closeSync(existing); }
      }
    } finally {
      try {
        if (sameFile(fstatSync(fd),lstatSync(staging))) unlinkSync(staging);
      } finally { closeSync(fd); }
    }
  };
}

// Partition once before computing medians. Never serialize the grouping key or rows.
function addSaveComparisons(groups, rows, subjectOf, periodOf) {
  const buckets = new Map();
  for (const r of rows.filter(row=>row.source==='native')) {
    const basis = r.metrics.impressions != null ? 'impressions' : 'views';
    if (!(r.metrics[basis]>0) || r.metrics.saves==null) continue;
    const key = JSON.stringify([r.channel,r.type,subjectOf(r),periodOf(r),basis]);
    if (!buckets.has(key)) buckets.set(key,[]);
    buckets.get(key).push(r);
  }
  const limit = 20;
  for (const posts of [...buckets.values()].sort((a,b)=>b.length-a.length)) {
    const first = posts[0];
    const group = groups.get([first.source,first.channel,first.type].join('/'));
    if(posts.length===1){
      const singles=group.saveComparisonInsufficient ??= [];
      if(singles.length>=limit) {
        group.omittedSaveComparisonInsufficient=(group.omittedSaveComparisonInsufficient??0)+1;
        continue;
      }
      const {basis,windowDays,group:[entry]}=anSaveComparison([],first);
      singles.push({subject:subjectOf(first),period:periodOf(first),periodKind:first.periodKind??'unknown',origin:first.origin??'unknown',coverage:first.coverage??'unknown',basis,windowDays,posts:1,exposure:entry.exposure,saves:entry.saves,saveRatePct:entry.rate,...(entry.likes===null?{}:{likes:entry.likes})});
      continue;
    }
    const comparisons = group.saveComparisons ??= [];
    if (comparisons.length>=limit) {
      group.omittedSaveComparisons = (group.omittedSaveComparisons ?? 0)+1;
      continue;
    }
    const {basis,windowDays,medianExposure,medianRate,validLikes,moreSaved} = anSaveComparison(posts,first);
    comparisons.push({subject:subjectOf(first),period:periodOf(first),periodKind:first.periodKind,origin:first.origin,coverage:first.coverage,basis,windowDays,posts:posts.length,medianExposure,medianSaveRatePct:medianRate,
      ...(validLikes ? {validLikes,moreSaved} : {})});
  }
}

// Range statistics over observations, never sums of overlapping or cumulative values.
function summarize(document) {
  const groups = new Map();
  const rows = wpMergeReports([],document);
  // Report-local anonymous IDs: no handles, URLs, properties, dates or text leave this process.
  const subjects = new Map(), periods = new Map(), per = new Map();
  const tag = (map,key,prefix) => { if (!map.has(key)) map.set(key,prefix+(map.size+1)); return map.get(key); };
  const subjectOf = r => tag(subjects,JSON.stringify([r.source,r.channel,r.account||null,r.property||null,
    r.source==='native' && (!r.account || !['period','lifetime'].includes(r.periodKind) || !['csv','api','manual'].includes(r.origin) || !['reported','complete'].includes(r.coverage)) ? r.url : null]),"S");
  const periodOf=r=>tag(periods,JSON.stringify([r.start,r.end,r.periodKind??null,r.origin??null,r.coverage??null]),"P");
  for (const row of rows) {
    const {source,channel,type,metrics,start,end} = row, key = [source,channel,type].join("/");
    if (!groups.has(key)) { groups.set(key,{source,channel,type,snapshots:0}); per.set(key,new Map()); }
    const subject=subjectOf(row), period=periodOf(row), id=subject+"/"+period;
    const group=groups.get(key), scopes=per.get(key); group.snapshots++;
    if (!scopes.has(id)) scopes.set(id,{subject,period,periodKind:row.periodKind??"unknown",origin:row.origin??"unknown",coverage:row.coverage??"unknown",windowDays:1+(Date.parse(end)-Date.parse(start))/86400000,snapshots:0,metrics:{}});
    const scope=scopes.get(id); scope.snapshots++;
    for (const [name,value] of Object.entries(metrics)) {
      const metric=scope.metrics[name]??={count:0,min:value,max:value}; metric.count++;
      metric.min=Math.min(metric.min,value); metric.max=Math.max(metric.max,value);
    }
  }
  for (const [key,group] of groups) {
    const scopes=[...per.get(key).values()].sort((a,b)=>b.snapshots-a.snapshots);
    group.observations=scopes.slice(0,40);
    if(scopes.length>40) group.omittedObservations=scopes.length-40;
    // Compatibility only for unambiguous data: never collapse multiple identities or periods.
    if(scopes.length===1) group.metrics=scopes[0].metrics;
  }
  addSaveComparisons(groups,rows,subjectOf,periodOf);
  return {groups:[...groups.values()]};
}

function read(path, limit) {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > limit) throw Error();
  return JSON.parse(decoder.decode(readFileSync(path)));
}
function load(args) {
  const options = new Map();
  for (let i=0; i<args.length; i+=2) {
    const name = args[i], path = args[i+1];
    if (!['--settings','--reports','--inbox'].includes(name) || options.has(name) || !path || path.startsWith('--')) throw Error();
    options.set(name,path);
  }
  const config = read(options.get('--settings') ?? new URL('./examples/settings.json',import.meta.url),maxBytes);
  if (config?.format !== 'workposts-settings-1') throw Error();
  validateWorkSettings(config.settings);
  const reports = options.has('--reports') ? summarize(read(options.get('--reports'),10*maxBytes)) : null;
  const save = options.has('--inbox') ? inbox(options.get('--inbox')) : null;
  return {settings:config.settings,reports,save};
}

function output(result) {
  return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};
}
function callTool(name, args, {settings,reports,save}) {
  const fail = text => name === delivery.name
    ? {isError:true,...output({status:'failed',count:0})}
    : {isError:true,content:[{type:'text',text}]};
  let result;
  if (name === summary.name || name === themes.name) {
    if (!only(args,[])) return fail('引数は指定できません。');
    result = name === themes.name ? styleGuide(settings) : reports;
  } else {
    const doc = args.source;
    if (!only(args,['source']) || !only(doc,['format','publicOK','input']) ||
        doc.format !== 'workposts-source-1' || doc.publicOK !== true ||
        !only(doc.input,Object.keys(input.properties))) {
      return fail('候補化の許可がある workposts-source-1 の素材だけを指定してください。');
    }
    for (const [field,value] of Object.entries(doc.input)) {
      const prop = input.properties[field];
      if (field === 'imageUrl' && value === null) continue;
      if (prop.type === 'object' ?
          !only(value,Object.keys(prop.properties)) || !Object.values(value).every(s=>typeof s === 'string') :
          typeof value !== 'string') return fail('素材の入力形式を確認してください。');
    }
    result = capture(doc,settings);
    if (result.drafts.length > 100) return fail('テーマを絞り、下書きを100件以内にしてください。');
  }
  const bytes = Buffer.from(JSON.stringify(result));
  if (bytes.length>maxBytes) return fail('テーマを絞るか素材を短くしてください。');
  if (name === delivery.name) {
    const count = result.drafts.length;
    try { return output({status:count ? save(bytes) : 'held',count}); }
    catch { return fail(); }
  }
  return output(result);
}

const error = (id,code,message,data) => ({jsonrpc:'2.0',id,error:{code,message,data}});

function handler(config) {
  const tools = [suggest,themes];
  if (config.reports) tools.push(summary);
  if (config.save) tools.push(delivery);
  const capabilities = {tools:{}};
  let initialized = false, ready = false;
  return message => {
    if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string')
      return error(null,-32600,'Invalid request');
    const {id,method,params={}} = message;
    if (id === undefined) {
      if (initialized && method === 'notifications/initialized') ready = true;
      return; // No response to notifications.
    }
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(null,-32600,'Invalid id');
    const invalid = () => error(id,-32602,'Invalid params');
    if (!object(params)) return invalid();
    const meta = params._meta;
    const version = meta?.[prefix+'protocolVersion'];
    const modern = version !== undefined;
    const reply = result => ({jsonrpc:'2.0', id, result:modern
      ? {...result,resultType:'complete',_meta:{[prefix+'serverInfo']:serverInfo}} : result});

    // Stateless metadata (2026) and the earlier initialize/initialized handshake.
    if (modern) {
      if (typeof version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version)) return invalid();
      if (version !== current) return error(id,-32022,'Unsupported protocol version',{requested:version,supported:[current]});
      if (!object(meta[prefix+'clientCapabilities'])) return invalid();
      if (method === 'server/discover') return reply({supportedVersions:[current],capabilities});
    } else if (method === 'initialize') {
      if (initialized || typeof params.protocolVersion !== 'string') return invalid();
      initialized = true;
      const protocolVersion = legacy.includes(params.protocolVersion) ? params.protocolVersion : legacy[0];
      return reply({protocolVersion,capabilities,serverInfo});
    } else if (!ready && method !== 'ping') {
      return error(id,-32600,'Initialize first or supply protocol metadata');
    }
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({tools});
    if (method !== 'tools/call') return error(id,-32601,'Method not found');
    if (!tools.some(tool=>tool.name === params.name) ||
        (params.arguments !== undefined && !object(params.arguments))) return invalid();
    try { return reply(callTool(params.name,params.arguments ?? {},config)); }
    catch { return error(id,-32603,'Tool execution failed'); }
  };
}

async function serve(handle) {
  // Keep at most one bounded UTF-8 frame. Discard oversized frames through their newline.
  const frame = Buffer.alloc(maxBytes);
  let size = 0;
  for await (const chunk of process.stdin) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10,start);
      const end = newline < 0 ? chunk.length : newline;
      if (size+end-start <= maxBytes) chunk.copy(frame,size,start,end);
      size += end-start;
      if (newline < 0) break;
      start = newline+1;
      let response;
      if (size > maxBytes) response = error(null,-32600,'Request too large');
      else {
        try { response = handle(JSON.parse(decoder.decode(frame.subarray(0,size)))); }
        catch { response = error(null,-32700,'Parse error'); }
      }
      size = 0;
      if (response && !process.stdout.write(JSON.stringify(response)+'\n')) await once(process.stdout,'drain');
    }
  }
}

if (import.meta.main) {
  try { await serve(handler(load(process.argv.slice(2)))); }
  catch {
    console.error('MCPを終了しました。設定・レポートのJSON、受信箱の場所・権限と起動引数を確認してください。');
    process.exitCode = 1;
  }
}

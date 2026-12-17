// The browser build embeds this function directly. No spreadsheet expressions are evaluated.
export function wpReportCsv(text, options = {}) {
  const fail = message => { throw new Error(message); };
  if (typeof text !== 'string' || text.length > 5000000 || !text.trim() || new TextEncoder().encode(text).length > 5000000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\uFFFD]/u.test(text)) fail('5 MB以内のUTF-8のCSVを選んでください。');
  const {source, channel, account = '', property, type = source === 'gsc' ? 'web' : 'post'} = options;
  const chart = source === 'gsc';
  if (!chart && source !== 'native') fail('集計元を選んでください。');
  if (chart && !['web','discover','googleNews','webAi','discoverAi','webMultimodal','webMultimodalAi'].includes(type)) fail('検索タイプを選んでください。');
  if (chart && (typeof property !== 'string' || !property.trim() || /[\r\n\\]/u.test(property) ||
      (property.startsWith('csv:') ? !property.slice(4).trim() : /\s/u.test(property)))) fail('プロパティを指定してください。');
  if (typeof channel !== 'string' || !channel.trim() || typeof account !== 'string' ||
      /[\r\n]/.test(channel + account)) fail('媒体とアカウントを確認してください。');

  // Read RFC-style escaped quotes and embedded newlines. Determine the delimiter from the header.
  const csv = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const headerLine = csv.trimStart().split('\n', 1)[0];
  const sep = [',', '，', '、', '\t'].find(c => headerLine.includes(c));
  if (!sep) fail('列名をカンマで区切ったCSVが必要です。');
  const rows = [];
  let row = [], cell = '', quoted = false, afterQuote = false;
  for (let i = 0; i <= csv.length; i++) {
    const char = csv[i] ?? '\n';
    if (quoted) {
      if (char !== '"') cell += char;
      else if (csv[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; afterQuote = true; }
    } else if (char === sep || char === '\n') {
      row.push(cell.trim());
      cell = ''; afterQuote = false;
      if (row.length > 80) fail('列が多すぎます。必要な項目だけを選んでください。');
      if (char === '\n') {
        if (row.length !== 1 || row[0]) rows.push(row);
        if (rows.length > 10001) fail('CSVは1万件以内に分けてください。');
        row = [];
      }
    } else if (char === '"') {
      if (afterQuote || cell.trim()) fail('CSVの引用符を確認してください。');
      quoted = true;
    } else if (!afterQuote) cell += char;
    else if (!/\s/u.test(char)) fail('CSVの引用符の後に余分な文字があります。');
  }
  if (quoted) fail('CSVの引用符が閉じていません。');
  if (rows.length < 2) fail('列名とデータ行が必要です。');
  const columns = {
    date:['日付'], clicks:['クリック数','クリック','合計クリック数'], impressions:['表示回数','表示数','合計表示回数','インプレッション','インプレッション数'],
    ctr:['クリック率','平均CTR'], position:['掲載順位','平均掲載順位','平均順位','average position'],
    url:['投稿URL','投稿リンク','ポストURL','記事URL','post URL','post link','permalink'],
    start:['開始日','集計開始日','start date'], end:['終了日','集計終了日','end date'],
    views:['閲覧数','再生数','視聴回数','動画再生数','ビュー数','ビュー'], reach:['リーチ','リーチ数'],
    likes:['いいね','いいね数','高評価数','スキ','スキ数'], comments:['コメント','コメント数'],
    shares:['シェア','シェア数','共有数'], saves:['保存','保存数','ブックマーク','ブックマーク数','Bookmarks','bookmark_count'], reposts:['リポスト','リポスト数'],
    quotes:['引用','引用数','引用ポスト数'], watchMinutes:['総再生時間（分）','再生時間（分）','watch time (minutes)'],
    subscribers:['登録者数','チャンネル登録者数','購読者数'], followers:['フォロワー数','フォロワー'],reactions:['リアクション','リアクション数']
  };
  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g,'');
  const labels = new Map();
  for (const [key,names] of Object.entries(columns)) for (const n of [key,...names]) labels.set(normalize(n), key);
  const header = rows.shift();
  const fields = header.map(h => labels.get(normalize(h)));
  if (chart && !fields.includes('date')) fail('クエリやページの合計は使えません。日付別のグラフ（Chart.csv）を選んでください。');
  const chartFields = ['date','clicks','impressions','ctr','position'];
  if (fields.some(k => !k || (chart ? !chartFields.includes(k) : ['position','ctr','date'].includes(k))))
    fail('対応していない列名があります。指定の項目だけを使用してください。');
  if (new Set(fields).size !== fields.length) fail('重複した列名があります。');
  if (chart && (!fields.includes('clicks') || !fields.includes('impressions'))) fail('クリック数と表示回数の列が必要です。');
  if (!chart && !fields.includes('url')) fail('投稿URLの列が必要です。');
  const reports = [], seen = new Set(), daily = [];
  let first, last, clicks = 0, impressions = 0, weighted = 0, hasPosition = fields.includes('position');
  for (const [index,values] of rows.entries()) {
    const error = message => fail((index + 2) + '行目　' + message);
    if (values.length !== fields.length) error('列数が一致しません。桁区切りのある数値は引用符で囲んでください。');
    const data = Object.fromEntries(fields.map((k,i) => [k,values[i]]));
    const date = value => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)
        error('実在する日付をYYYY-MM-DD形式で指定してください。');
      return value;
    };
    const number = (value,decimal=false) => {
      const v = value.normalize('NFKC').replace(/、/g,',');
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v) || (!decimal && v.includes('.')))
        error('負数や数式を使わず、数値を確認してください。');
      const n = Number(v.replace(/,/g,''));
      if (!Number.isFinite(n) || n > Number.MAX_SAFE_INTEGER) error('数値が大きすぎます。');
      return n;
    };
    if (chart) {
      const day = date(data.date);
      if (seen.has(day)) error('同じ日付が複数あります。');
      seen.add(day);
      if (!first || day < first) first = day;
      if (!last || day > last) last = day;
      const c = number(data.clicks), n = number(data.impressions);
      const point = {date:day, clicks:c, impressions:n};
      if (data.ctr && !['—','-'].includes(data.ctr)) number(data.ctr.replace(/\s*[%％]$/u,''),true);
      if (data.position && !['—','-'].includes(data.position)) {
        const position = number(data.position,true);
        if (n && position < 1) error('掲載順位を確認してください。');
        if (n && type === 'web') point.position = position;
        weighted += n * position;
      } else if (n) hasPosition = false;
      daily.push(point);
      clicks += c; impressions += n;
      if (!Number.isSafeInteger(clicks) || !Number.isSafeInteger(impressions)) error('合計が大きすぎます。');
    } else {
      const start = date(data.start || options.start), end = date(data.end || options.end);
      if (start > end) error('集計開始日と終了日が逆です。');
      const url = data.url;
      let u;
      try { u = new URL(url); } catch {}
      if (!u || !/^https:\/\//i.test(url) || u.username || u.password || u.port ||
          /[\s\\]/u.test(url) || u.pathname === '/') error('公開した投稿のHTTPS URLを指定してください。');
      const key = JSON.stringify([u.href,start,end]);
      if (seen.has(key)) error('同じ投稿・期間のデータが重複しています。');
      seen.add(key);
      const metrics = {};
      for (const k of fields) if (!['url','start','end'].includes(k) && data[k] !== '')
        metrics[k] = number(data[k], k === 'watchMinutes');
      if (!Object.keys(metrics).length) error('実測した指標が1つ以上必要です。');
      reports.push({source, channel, account, url, start, end, type:'post', periodKind:'period',origin:'csv',coverage:'reported', metrics});
    }
  }
  if (chart) {
    const metrics = {clicks, impressions};
    if (hasPosition && impressions && type === 'web') metrics.position = weighted / impressions;
    daily.sort((a,b)=>a.date.localeCompare(b.date));
    reports.push({source, channel, account, property, start:first, end:last, type, metrics, daily});
  }
  return {format:'workposts-metrics-1',reports};
}

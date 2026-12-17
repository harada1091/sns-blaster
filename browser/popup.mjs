import {homes, activeHomes, openHome} from './tabs.mjs';
const feeds = document.getElementById('feeds');
const help = document.getElementById('help');
function button(label, channel, fresh) {
  const b = document.createElement('button');
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.onclick = async () => {
    feeds.inert = true;
    try {
      await openHome(chrome, channel, fresh);
      window.close();
    } catch {
      help.textContent = '切り替えられませんでした。もう一度選んでください。';
      feeds.inert = false;
    }
  };
  return b;
}
function span(text, cls) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}
try {
  const {tracked} = await activeHomes(chrome);
  const count = Object.keys(tracked).length;
  document.getElementById('count').textContent = count + ' タブ';
  if (count) help.textContent = '＋ は別タブで開きます。切替は各SNSで。';
  for (const [key, [name]] of Object.entries(homes)) {
    if (key === 'github') {
      const header = document.createElement('h2');
      header.textContent = '開発・連絡';
      feeds.append(header);
    }
    const row = document.createElement('div');
    const open = Object.hasOwn(tracked, key);
    const label = open ? 'のタブに戻る' : 'のホームを開く';
    const main = button(name + label, key, false);
    const icon = document.createElement('img');
    icon.className = 'mark ' + key;
    icon.alt = '';
    icon.loading = 'lazy';
    icon.width = icon.height = 23;
    icon.src = 'icons/' + key + '.svg';
    main.append(icon, span(name, 'name'), span(open ? '戻る' : '開く ↗', open ? 'back' : 'new'));
    row.append(main);
    if (open) {
      const plus = button(name + 'のホームを別のタブで開く', key, true);
      plus.textContent = '＋';
      row.append(plus);
    }
    feeds.append(row);
  }
} catch {
  help.textContent = 'タブを確認できませんでした。拡張機能を再度開いてください。';
}

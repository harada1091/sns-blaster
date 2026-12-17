// The only navigation destinations. A tracked tab is activated, never redirected.
export const homes = Object.freeze({
  facebook:  ['Facebook',  'https://www.facebook.com/'],
  linkedin:  ['LinkedIn',  'https://www.linkedin.com/feed/'],
  x:         ['X',         'https://x.com/home'],
  threads:   ['Threads',   'https://www.threads.com/'],
  instagram: ['Instagram', 'https://www.instagram.com/'],
  note:      ['note',      'https://note.com/'],
  substack:  ['Substack',  'https://substack.com/home'],
  youtube:   ['YouTube',   'https://www.youtube.com/'],
  tiktok:    ['TikTok',    'https://www.tiktok.com/'],
  github:    ['GitHub',    'https://github.com/'],
  discord:   ['Discord',   'https://discord.com/channels/@me'],
  line:      ['LINE公式',  'https://manager.line.biz/']
});

export async function activeHomes(api) {
  const {id} = await api.windows.getCurrent();
  const key = 'workposts-' + id;
  const stored = (await api.storage.session.get(key))[key] || {};
  const tracked = {};
  for (const channel of Object.keys(homes)) {
    const tabId = stored[channel];
    if (!Number.isInteger(tabId) || tabId < 0) continue;
    const tab = await api.tabs.get(tabId).catch(() => null);
    if (tab && tab.windowId === id) tracked[channel] = tabId;
  }
  return {id, key, tracked};
}

export async function openHome(api, channel, fresh = false) {
  if (!Object.hasOwn(homes, channel)) throw new Error('対象外の媒体です。');
  const {id, key, tracked} = await activeHomes(api);
  if (fresh || !Object.hasOwn(tracked, channel)) {
    // Activating a tab closes the action popup. Save first, then switch.
    const tab = await api.tabs.create({windowId: id, url: homes[channel][1], active: false});
    tracked[channel] = tab.id;
    await api.storage.session.set({[key]: tracked});
  }
  await api.tabs.update(tracked[channel], {active: true});
}

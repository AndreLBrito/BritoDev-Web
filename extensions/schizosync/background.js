const extension = globalThis.browser || chrome;
const core = globalThis.SchizoSyncExtension;
const storageKey = 'schizosync-link';
const optionsMenuId = 'schizosync-options';
const preferenceKeys = ['schizosync-placement', 'schizosync-bar-metrics', 'schizosync-bar-channel'];

async function preferences() {
  const [placement, metrics, channel] = preferenceKeys;
  const stored = await extension.storage.local.get(preferenceKeys);
  return {
    placement: core.barPlacement(stored[placement]),
    metrics: core.metricSelection(stored[metrics]),
    channel: core.channelId(stored[channel]) ? stored[channel] : '',
  };
}

if (extension.storage.local.setAccessLevel) {
  void extension.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
}

async function getLink() {
  const link = (await extension.storage.local.get(storageKey))[storageKey];
  return link && core.backendOrigin(link.origin) === link.origin && typeof link.token === 'string'
    ? link
    : null;
}

async function api(origin, path, { token, method = 'GET', body } = {}) {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (method !== 'GET') headers.set('X-SchizoSync', '1');
  if (body) headers.set('Content-Type', 'application/json');
  try {
    const response = await fetch(origin + '/extension/v1' + path, {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) return { ok: true };
    const data = await response.json().catch(() => null);
    if (response.ok && data && typeof data === 'object') return { ok: true, data };
    const reason =
      response.status === 401
        ? 'session'
        : response.status === 403
          ? 'plan'
          : response.status === 404
            ? 'missing'
            : response.status === 409
              ? 'reauthorize'
              : response.status === 429
                ? 'limit'
                : 'server';
    return { ok: false, reason };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

async function handle(message, sender) {
  const ownPage = sender.url === extension.runtime.getURL('options.html');
  const youtube = sender.frameId === 0 && !!sender.tab && core.youtubePage(sender.url);
  if ((!ownPage && !youtube) || !message || typeof message.action !== 'string')
    return { ok: false, reason: 'request' };
  if (youtube && message.action === 'preferences') return { ok: true, ...(await preferences()) };
  if (youtube && message.action === 'setPlacement') {
    await extension.storage.local.set({
      [preferenceKeys[0]]: core.barPlacement(message.placement),
    });
    return { ok: true };
  }
  const link = await getLink();
  if (youtube && message.action === 'tabChannel') {
    const key = 'channel:' + sender.tab.id;
    if (!link || !message.avatar || core.avatarKey(message.avatar) === '')
      return { ok: true, channel: '' };
    if (message.channel === '') await extension.storage.session.remove(key);
    else if (core.channelId(message.channel)) {
      await extension.storage.session.set({
        [key]: { avatar: core.avatarKey(message.avatar), channel: message.channel },
      });
    }
    const saved = (await extension.storage.session.get(key))[key];
    return {
      ok: true,
      channel: saved?.avatar === core.avatarKey(message.avatar) ? saved.channel : '',
    };
  }

  if (youtube && message.action === 'options') {
    await extension.runtime.openOptionsPage();
    return { ok: true };
  }
  if (message.action === 'status' && ownPage)
    return { ok: true, origin: link?.origin, expires: link?.expires };
  if (message.action === 'pair' && ownPage) {
    const origin = core.backendOrigin(message.origin);
    if (link || !origin || !/^[A-Za-z0-9_-]{22}$/.test(message.code))
      return { ok: false, reason: 'request' };
    const result = await api(origin, '/exchange', { method: 'POST', body: { code: message.code } });
    if (!result.ok) return result;
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(result.data.token) ||
      !Number.isFinite(Date.parse(result.data.expires))
    )
      return { ok: false, reason: 'server' };
    await extension.storage.local.set({
      [storageKey]: { origin, token: result.data.token, expires: result.data.expires },
    });
    return { ok: true, origin, expires: result.data.expires };
  }
  if (!link) return { ok: false, reason: 'unpaired' };
  const { origin, token } = link;
  if (message.action === 'disconnect' && ownPage) {
    const revoke = await api(origin, '/session', { method: 'DELETE', token });
    await extension.storage.session.clear();
    await extension.storage.local.remove([storageKey, 'schizosync-bar-channel']);
    return { ok: true, revoked: revoke.ok || revoke.reason === 'session' };
  }
  if (message.action === 'channels') {
    const result = await api(
      origin,
      message.identify && youtube ? '/channels?identify=true' : '/channels',
      { token },
    );
    if (!result.ok) return result;
    if (!Array.isArray(result.data.channels)) return { ok: false, reason: 'server' };
    return {
      ok: true,
      origin,
      channels: result.data.channels.filter((channel) => core.channelId(channel?.id)),
    };
  }
  if (
    youtube &&
    message.action === 'summary' &&
    core.channelId(message.channel) &&
    [7, 28].includes(message.days)
  ) {
    const result = await api(
      origin,
      '/channels/' + message.channel + '/summary?days=' + message.days,
      { token },
    );
    if (result.ok && (result.data.id !== message.channel || result.data.days !== message.days))
      return { ok: false, reason: 'server' };
    return result;
  }
  return { ok: false, reason: 'request' };
}

extension.runtime.onMessage.addListener((message, sender, reply) => {
  void handle(message, sender).then(reply, () => reply({ ok: false, reason: 'server' }));
  return true;
});

function openOptions() {
  void extension.runtime.openOptionsPage();
}

extension.runtime.onInstalled.addListener(() => {
  extension.contextMenus.create({
    id: optionsMenuId,
    title: 'Configurações do SchizoSync',
    contexts: ['action'],
  });
});
extension.contextMenus.onClicked.addListener(({ menuItemId }) => {
  if (menuItemId === optionsMenuId) openOptions();
});
extension.action.onClicked.addListener(openOptions);

extension.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const linkChanged = Boolean(changes[storageKey]);
  if (!linkChanged && !preferenceKeys.some((key) => changes[key])) return;
  void Promise.all([extension.tabs.query({}), preferences()])
    .then(([tabs, options]) =>
      Promise.allSettled(
        tabs.map((tab) =>
          extension.tabs.sendMessage(tab.id, {
            action: 'preferencesChanged',
            options,
            linkChanged,
          }),
        ),
      ),
    )
    .catch(() => {});
});

extension.tabs.onRemoved.addListener((tabId) => {
  void extension.storage.session.remove('channel:' + tabId).catch(() => {});
});

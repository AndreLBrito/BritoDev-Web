const extension = globalThis.browser || chrome;
const core = globalThis.SchizoSyncExtension;
const storageKey = 'schizosync-link';
const optionsMenuId = 'schizosync-options';
const channelPreference = 'schizosync-bar-channel';
const preferenceKeys = core.networks
  .flatMap((network) =>
    ['placement', 'bar-metrics'].map((name) => core.preferenceKey(name, network)),
  )
  .concat(channelPreference);

async function preferences(network) {
  const placement = core.preferenceKey('placement', network);
  const metrics = core.preferenceKey('bar-metrics', network);
  const stored = await extension.storage.local.get([placement, metrics, channelPreference]);
  return {
    placement: core.barPlacement(stored[placement]),
    metrics: core.metricSelection(stored[metrics], network),
    channel:
      network === 'YouTube' && core.channelId(stored[channelPreference])
        ? stored[channelPreference]
        : '',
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
          ? data?.code === 'network_unavailable'
            ? 'network_unavailable'
            : 'plan'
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
  const network = sender.frameId === 0 && sender.tab ? core.platform(sender.url) : '';
  const youtube = network === 'YouTube';
  if ((!ownPage && !network) || !message || typeof message.action !== 'string')
    return { ok: false, reason: 'request' };
  if (network && message.action === 'preferences')
    return { ok: true, ...(await preferences(network)) };
  if (network && message.action === 'setPlacement') {
    await extension.storage.local.set({
      [core.preferenceKey('placement', network)]: core.barPlacement(message.placement),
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

  if (network && !youtube && message.action === 'tabDestination') {
    const key = 'destination:' + sender.tab.id + ':' + network;
    const identity =
      typeof message.identity === 'string' && /^[a-zA-Z0-9._-]{0,64}$/.test(message.identity)
        ? message.identity
        : '';
    if (!link) return { ok: false, reason: 'unpaired' };
    if (message.channel === '') await extension.storage.session.remove(key);
    else if (core.destinationId(message.channel)) {
      await extension.storage.session.set({ [key]: { identity, channel: message.channel } });
    }
    const saved = (await extension.storage.session.get(key))[key];
    return { ok: true, channel: saved?.identity === identity ? saved.channel : '' };
  }
  if (network && message.action === 'options') {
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
  if (network && message.action === 'related') {
    const reference = core.postReference(network, sender.url);
    if (!reference) return { ok: false, reason: 'request' };
    const result = await api(
      origin,
      '/publications/' + network + '/' + encodeURIComponent(reference),
      { token },
    );
    return { ...result, origin };
  }
  if (network && !youtube && message.action === 'destinations') {
    const result = await api(origin, '/destinations/' + network, { token });
    if (!result.ok)
      return result.reason === 'plan' ? { ok: false, reason: 'publication_access' } : result;
    if (!Array.isArray(result.data.destinations)) return { ok: false, reason: 'server' };
    return {
      ok: true,
      origin,
      destinations: result.data.destinations.filter(
        (item) => core.destinationId(item?.id) && typeof item.title === 'string',
      ),
    };
  }
  if (message.action === 'channels' && (youtube || ownPage)) {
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
      publications: result.data.publications === true,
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
  void extension.tabs
    .query({})
    .then((tabs) =>
      Promise.allSettled(
        tabs.map((tab) =>
          extension.tabs.sendMessage(tab.id, { action: 'preferencesChanged', linkChanged }),
        ),
      ),
    )
    .catch(() => {});
});

extension.tabs.onRemoved.addListener((tabId) => {
  void extension.storage.session
    .remove([
      'channel:' + tabId,
      ...core.networks.map((network) => 'destination:' + tabId + ':' + network),
    ])
    .catch(() => {});
});

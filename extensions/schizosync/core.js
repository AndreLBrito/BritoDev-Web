(() => {
  const youtubeHosts = new Set(['www.youtube.com', 'studio.youtube.com']);
  const channelPattern = /^UC[A-Za-z0-9_-]{22}$/;
  const channelId = (value) => typeof value === 'string' && channelPattern.test(value);

  function youtubePage(address) {
    try {
      const url = new URL(address);
      return url.protocol === 'https:' && youtubeHosts.has(url.hostname);
    } catch {
      return false;
    }
  }

  const networkHosts = {
    YouTube: [...youtubeHosts],
    Instagram: ['www.instagram.com', 'instagram.com'],
    Facebook: ['www.facebook.com', 'facebook.com', 'business.facebook.com'],
    TikTok: ['www.tiktok.com', 'tiktok.com'],
  };

  function safeAddress(value) {
    if (typeof value !== 'string' || value.length > 2048) return;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
    } catch {
      /* Ignore a page that cannot be identified. */
    }
  }

  function platform(address) {
    const host = safeAddress(address)?.hostname;
    return Object.keys(networkHosts).find((network) => networkHosts[network].includes(host)) || '';
  }

  function postReference(network, value) {
    const url = safeAddress(value);
    if (!url) return '';
    const host = url.hostname;
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
    const [first, second, third] = parts;
    if (network === 'YouTube') {
      let id = '';
      if (host === 'youtu.be' && parts.length === 1) id = first;
      if (['www.youtube.com', 'youtube.com'].includes(host)) {
        if (first === 'watch' && parts.length === 1 && url.searchParams.getAll('v').length === 1)
          id = url.searchParams.get('v');
        if (['shorts', 'live'].includes(first) && parts.length === 2) id = second;
      }
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (
      network === 'Instagram' &&
      networkHosts.Instagram.includes(host) &&
      ['p', 'reel', 'reels', 'tv'].includes(first) &&
      parts.length === 2
    )
      return /^[A-Za-z0-9_-]{3,32}$/.test(second) ? second : '';
    let id = '';
    if (
      network === 'TikTok' &&
      networkHosts.TikTok.includes(host) &&
      parts.length === 3 &&
      first.startsWith('@') &&
      second === 'video'
    )
      id = third;
    if (
      network === 'Facebook' &&
      ['www.facebook.com', 'facebook.com', 'm.facebook.com'].includes(host)
    ) {
      if (
        ['watch', 'video.php'].includes(first) &&
        parts.length === 1 &&
        url.searchParams.getAll('v').length === 1
      )
        id = url.searchParams.get('v');
      if (first === 'reel' && parts.length === 2) id = second;
      if (second === 'videos' && parts.length === 3) id = third;
    }
    return /^[0-9]{4,32}$/.test(id) ? id : '';
  }

  function accountReference(network, value) {
    const url = safeAddress(value);
    if (!url || platform(value) !== network) return '';
    if (network === 'Facebook' && url.hostname === 'business.facebook.com') {
      const asset = url.searchParams.get('asset_id') || '';
      return /^\d{4,32}$/.test(asset) ? asset : '';
    }
    if (network === 'Facebook' && url.pathname === '/profile.php')
      return /^\d{4,32}$/.test(url.searchParams.get('id') || '') ? url.searchParams.get('id') : '';
    const match = /^\/(@?[a-zA-Z0-9._]{1,64})\/?$/.exec(url.pathname);
    if (!match || (network === 'TikTok' && !match[1].startsWith('@'))) return '';
    const account = match[1].replace(/^@/, '').toLowerCase();
    return [
      'explore',
      'accounts',
      'direct',
      'settings',
      'home',
      'me',
      'reels',
      'notifications',
      'messages',
      'watch',
      'profile.php',
      'saved',
      'login',
    ].includes(account)
      ? ''
      : account;
  }

  function accountMatch(network, reference, destinations) {
    if (!reference) return '';
    const matches = destinations.filter(({ title }) => {
      const label = title.trim();
      if (/^@[a-z0-9._]{1,64}$/i.test(label)) return label.slice(1).toLowerCase() === reference;
      if (network === 'Facebook' && /^\d{4,32}$/.test(label)) return label === reference;
      return accountReference(network, label) === reference;
    });
    return matches.length === 1 ? matches[0].id : '';
  }

  const workspaceMetrics = {
    tracked: 'Publicações acompanhadas',
    scheduled: 'Agendadas',
    failed: 'Com falha',
  };

  function metricLabels(network) {
    return network === 'YouTube' ? barMetrics : workspaceMetrics;
  }

  function preferenceKey(name, network) {
    return 'schizosync-' + name + (network === 'YouTube' ? '' : '-' + network.toLowerCase());
  }

  const destinationId = (value) =>
    typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

  function studioChannel(address) {
    const url = new URL(address);
    const [, prefix, id] = url.pathname.split('/');
    return url.origin === 'https://studio.youtube.com' && prefix === 'channel' && channelId(id)
      ? id
      : '';
  }

  function backendOrigin(value) {
    try {
      const url = new URL(String(value).trim());
      return url.protocol === 'https:' &&
        url.pathname === '/' &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
        ? url.origin
        : '';
    } catch {
      return '';
    }
  }

  function avatarAddress(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        ['yt3.ggpht.com', 'yt3.googleusercontent.com'].includes(url.hostname)
        ? url.href
        : '';
    } catch {
      return '';
    }
  }

  function avatarKey(address) {
    const safe = avatarAddress(address);
    if (!safe) return '';
    const path = new URL(safe).pathname.replace(/=[^/]+$/, '');
    // Uploaded YouTube avatars can use a bare opaque path or a path below /ytc or /a-.
    return /^\/(?:ytc\/|a-\/)?[A-Za-z0-9_-]{20,}$/.test(path) ? path : '';
  }

  function avatarChannel(avatar, channels) {
    const key = avatarKey(avatar);
    if (!key) return '';
    const matches = channels.filter((channel) => avatarKey(channel.avatar) === key);
    return matches.length === 1 ? matches[0].id : '';
  }

  function accountChannel(href) {
    try {
      const url = new URL(href);
      const match = /^\/channel\/(UC[A-Za-z0-9_-]{22})\/?$/.exec(url.pathname);
      return url.origin === 'https://www.youtube.com' && match ? match[1] : '';
    } catch {
      return '';
    }
  }

  // A result is valid only for the exact tab context and query that started it.
  function requests() {
    let generation = 0;
    return {
      begin() {
        return ++generation;
      },
      cancel() {
        generation++;
      },
      accepts(ticket) {
        return ticket === generation;
      },
    };
  }

  const barMetrics = {
    views: 'Visualizações',
    watchMinutes: 'Horas assistidas',
    netSubscribers: 'Saldo de inscritos',
    likes: 'Curtidas',
  };

  function metricSelection(value, network = 'YouTube') {
    if (!Array.isArray(value))
      return network === 'YouTube'
        ? ['views', 'watchMinutes', 'netSubscribers']
        : Object.keys(workspaceMetrics);
    return Object.keys(metricLabels(network)).filter((metric) => value.includes(metric));
  }

  function barPlacement(value) {
    if (value === 'left' || value === 'right') return value;
    if (
      value &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y) &&
      value.x >= 0 &&
      value.x <= 1 &&
      value.y >= 0 &&
      value.y <= 1
    ) {
      return { x: value.x, y: value.y };
    }
    return 'auto';
  }

  globalThis.SchizoSyncExtension = {
    barMetrics,
    networks: Object.keys(networkHosts),
    platform,
    postReference,
    accountReference,
    accountMatch,
    destinationId,
    preferenceKey,
    metricLabels,
    metricSelection,
    barPlacement,
    youtubePage,
    studioChannel,
    channelId,
    backendOrigin,
    avatarAddress,
    avatarKey,
    avatarChannel,
    accountChannel,
    requests,
  };
})();

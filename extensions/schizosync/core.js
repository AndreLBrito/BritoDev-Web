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

  function metricSelection(value) {
    if (!Array.isArray(value)) return ['views', 'watchMinutes', 'netSubscribers'];
    return Object.keys(barMetrics).filter((metric) => value.includes(metric));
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

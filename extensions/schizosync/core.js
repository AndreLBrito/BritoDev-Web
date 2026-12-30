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

  globalThis.SchizoSyncExtension = {
    youtubePage,
    studioChannel,
    channelId,
    backendOrigin,
    avatarAddress,
    requests,
  };
})();

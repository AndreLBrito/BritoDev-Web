(() => {
  const extension = globalThis.browser || chrome;
  const core = globalThis.SchizoSyncExtension;
  const requestOrder = core.requests();
  if (!document.body || document.getElementById('schizosync-extension')) return;

  const container = document.createElement('div');
  container.id = 'schizosync-extension';
  const shadow = container.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host{all:initial;position:fixed;inset:auto 20px 20px auto;z-index:2147483000;color-scheme:dark;color:#f1f5ff;font:14px/1.45 system-ui,sans-serif;direction:ltr}
    *{box-sizing:border-box} [hidden]{display:none!important} a{color:#d6fc54}
    button,select{font:inherit;color:inherit;background:#222b43;border:1px solid #495777;border-radius:9px;padding:7px 10px;max-width:100%}
    button{cursor:pointer} button:disabled{cursor:default;opacity:.55}
    :focus-visible{outline:2px solid #d6fc54;outline-offset:2px}
    .launcher{display:flex;align-items:center;gap:7px;background:#141c30;border:1px solid #d6fc54;color:#e1ff8c;box-shadow:0 6px 24px #0006}
    .panel{position:absolute;inset:auto 0 46px auto;width:min(340px,calc(100vw - 32px));max-height:min(540px,calc(100dvh - 84px));overflow:auto;
      border:1px solid #495777;border-radius:16px;background:#141c30;box-shadow:0 15px 45px #0008;padding:14px}
    .header,.actions,.identity{display:flex;align-items:center;gap:8px;min-width:0}.header{justify-content:space-between}
    h2,p{margin:0}h2{font-size:1rem}.identity{margin-top:8px}.identity strong{overflow-wrap:anywhere}
    .avatar{height:32px;width:32px;border-radius:50%}.muted{font-size:.86em;color:#becbea}.metric{font-size:1.55rem;color:#e1ff8c;font-weight:700}
    .body{display:grid;gap:9px;margin-top:9px}.actions{justify-content:space-between;flex-wrap:wrap}
    label{display:grid;gap:4px}select{width:100%;text-overflow:ellipsis}footer{margin-top:10px}
    @media(max-width:500px){:host{inset:auto 14px 14px auto}}
  `;
  shadow.append(style);

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    if (tag === 'button') element.type = 'button';
    return element;
  }

  const toggle = node('button', '', 'launcher');
  const icon = node('img');
  icon.src = extension.runtime.getURL('icon.png');
  icon.alt = '';
  icon.width = icon.height = 20;
  toggle.append(icon, 'SchizoSync');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'schizosync-panel');
  const panel = node('section', '', 'panel');
  panel.hidden = true;
  panel.id = 'schizosync-panel';
  panel.setAttribute('aria-label', 'SchizoSync');
  const heading = node('div', '', 'header');
  const close = node('button', 'Fechar');
  heading.append(node('h2', 'Métricas do canal'), close);
  const status = node('p', '', 'muted');
  status.setAttribute('role', 'status');
  const body = node('div', '', 'body');
  const channelLabel = node('label', 'Canal para consultar nesta aba');
  const channelSelect = node('select');
  channelLabel.append(channelSelect);
  const selectionOrigin = node('p', '', 'muted');
  const query = node('div', '', 'actions');
  const refresh = node('button', 'Atualizar');
  const periodLabel = node('label', 'Período');
  const period = node('select');
  period.append(new Option('7 dias', '7'), new Option('28 dias', '28', true, true));
  periodLabel.append(period);
  query.append(periodLabel, refresh);
  const metrics = node('div', '', 'body');
  const footer = node('footer');
  const dashboard = node('a', 'Abrir painel SchizoSync ↗');
  dashboard.target = '_blank';
  dashboard.rel = 'noopener';
  const configure = node('button', 'Configurar vínculo');
  footer.append(dashboard, configure);
  body.append(status, channelLabel, selectionOrigin, query, metrics);
  panel.append(heading, body, footer);
  shadow.append(toggle, panel);
  document.body.append(container);

  let href = location.href;
  let manual = '';
  let accountMenu = false;
  let heartbeat;

  async function send(message) {
    try {
      return (await extension.runtime.sendMessage(message)) || { ok: false, reason: 'network' };
    } catch {
      return { ok: false, reason: 'network' };
    }
  }

  const messages = {
    unpaired: 'Vincule a extensão a uma conta SchizoSync para consultar seus canais.',
    session: 'O vínculo expirou ou foi revogado. Abra as opções para vincular novamente.',
    plan: 'Seu acesso à extensão não inclui este canal.',
    missing: 'Este canal ainda não está conectado à conta do SchizoSync.',
    reauthorize: 'Reconecte este canal no painel do SchizoSync.',
    limit: 'A consulta atingiu o limite da API. Tente mais tarde.',
    network: 'O SchizoSync não respondeu. Confira se está aberto no endereço configurado.',
    server: 'O SchizoSync não conseguiu buscar os dados agora.',
  };

  function resetMetrics() {
    metrics.replaceChildren();
    query.hidden = true;
    selectionOrigin.textContent = '';
  }

  function date(dateValue) {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' }).format(
      new Date(dateValue + 'T00:00:00Z'),
    );
  }

  function display(data) {
    const identity = node('div', '', 'identity');
    const avatarUrl = core.avatarAddress(data.avatar);
    if (avatarUrl) {
      const avatar = node('img', '', 'avatar');
      avatar.src = avatarUrl;
      avatar.alt = '';
      avatar.referrerPolicy = 'no-referrer';
      identity.append(avatar);
    }
    identity.append(node('strong', data.title));
    const consulted = new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(data.checkedAt));
    metrics.replaceChildren(identity);
    if (data.views !== null && data.processedFrom && data.processedUntil) {
      metrics.append(
        node('strong', new Intl.NumberFormat('pt-BR').format(data.views), 'metric'),
        node(
          'p',
          'Visualizações nos dias processados, de ' +
            date(data.processedFrom) +
            ' a ' +
            date(data.processedUntil) +
            '.',
          'muted',
        ),
      );
    } else
      metrics.append(
        node('p', 'O YouTube Analytics ainda não retornou dias processados nesse período.'),
      );
    metrics.append(
      node(
        'p',
        'Período consultado: ' +
          date(data.requestedStart) +
          ' a ' +
          date(data.requestedEnd) +
          ' (horário do Pacífico).',
        'muted',
      ),
      node('p', 'Última consulta: ' + consulted, 'muted'),
    );
  }

  function usable(ticket, url) {
    return (
      requestOrder.accepts(ticket) &&
      url === location.href &&
      !panel.hidden &&
      !document.hidden &&
      !accountMenu
    );
  }

  async function load() {
    const ticket = requestOrder.begin();
    const url = location.href;
    resetMetrics();
    channelLabel.hidden = dashboard.hidden = true;
    configure.hidden = false;
    if (panel.hidden || document.hidden || accountMenu) return;
    status.textContent = 'Consultando o SchizoSync…';
    const linked = await send({ action: 'channels' });
    if (!usable(ticket, url)) return;
    if (!linked.ok) {
      status.textContent = messages[linked.reason] || messages.server;
      return;
    }
    dashboard.hidden = false;
    dashboard.href = linked.origin + '/pt-br/social-manager/#youtube';
    configure.hidden = true;
    const studio = core.studioChannel(url);
    const id = studio || manual;
    if (!studio) {
      channelLabel.hidden = false;
      channelSelect.replaceChildren(new Option('Selecione um canal autorizado', ''));
      for (const channel of linked.channels) {
        const option = new Option(
          channel.title + (channel.allowed ? '' : ' · limite do plano'),
          channel.id,
        );
        option.disabled = !channel.allowed;
        channelSelect.add(option);
      }
      channelSelect.value = manual;
    }
    if (!id) {
      status.textContent = linked.channels.length
        ? 'Selecione o canal que quer consultar nesta aba. O canal do vídeo aberto não define as métricas.'
        : 'Conecte um canal do YouTube no SchizoSync para começar.';
      return;
    }
    const current = linked.channels.find((channel) => channel.id === id);
    if (!current?.allowed) {
      status.textContent = current ? messages.plan : messages.missing;
      return;
    }
    selectionOrigin.textContent = studio
      ? 'Canal desta página do Studio'
      : 'Canal escolhido nesta aba';
    status.textContent = '';
    query.hidden = false;
    refresh.disabled = true;
    const result = await send({ action: 'summary', channel: id, days: Number(period.value) });
    if (!usable(ticket, url)) return;
    refresh.disabled = false;
    if (!result.ok || result.data?.id !== id) {
      status.textContent = messages[result.reason] || messages.server;
      return;
    }
    display(result.data);
  }

  function invalidate() {
    manual = '';
    requestOrder.cancel();
    resetMetrics();
    channelLabel.hidden = true;
    if (!panel.hidden) status.textContent = 'Confira o canal antes de consultar as métricas.';
  }

  function changePage() {
    if (href === location.href) return;
    href = location.href;
    accountMenu = false;
    invalidate();
    if (!panel.hidden && !document.hidden) void load();
  }

  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    clearInterval(heartbeat);
    if (open) {
      accountMenu = false;
      changePage();
      void load();
      close.focus();
      heartbeat = setInterval(() => {
        changePage();
        if (!document.hidden && !accountMenu) void load();
      }, 60000);
    } else {
      requestOrder.cancel();
      resetMetrics();
      toggle.focus();
    }
  }

  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  shadow.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) setOpen(false);
  });
  channelSelect.addEventListener('change', () => {
    manual = channelSelect.value;
    void load();
  });
  period.addEventListener('change', () => void load());
  refresh.addEventListener('click', () => void load());
  configure.addEventListener('click', () => void send({ action: 'options' }));
  window.addEventListener('yt-navigate-start', () => {
    if (!panel.hidden) invalidate();
    else manual = '';
  });
  window.addEventListener('yt-navigate-finish', () => {
    if (href !== location.href) changePage();
    else if (!panel.hidden && !document.hidden) void load();
  });
  window.addEventListener('popstate', changePage);
  window.addEventListener('pageshow', changePage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) invalidate();
    else if (!panel.hidden && !accountMenu) void load();
  });
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element) || event.target === container) return;
      if (
        event.target.closest(
          '#avatar-btn, ytd-account-item-renderer, ytd-multi-page-menu-renderer, ytcp-account-menu, ytcp-header #avatar',
        )
      ) {
        accountMenu = true;
        invalidate();
      } else if (accountMenu) {
        accountMenu = false;
        if (!panel.hidden) void load();
      }
    },
    true,
  );
  extension.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['schizosync-link']) {
      invalidate();
      if (!panel.hidden) void load();
    }
  });
  setInterval(changePage, 750);
})();

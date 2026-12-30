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
    :host{all:initial;position:fixed;inset:auto 14px 14px auto;z-index:2147483000;color-scheme:dark;color:#f1f5ff;font:13px/1.4 system-ui,sans-serif;direction:ltr}
    :host([data-placement="header"]){inset:var(--top) auto auto var(--left)}
    :host([data-placement="left"]){inset:auto auto 14px 14px}
    *{box-sizing:border-box} [hidden]{display:none!important} a{color:#dbf5a5}
    button,select{font:inherit;color:inherit;background:#24282c;border:1px solid #454a50;border-radius:7px;padding:5px 8px;max-width:100%}
    button{cursor:pointer} button:disabled{cursor:default;opacity:.55}
    :focus-visible{outline:2px solid #d5f78a;outline-offset:2px}
    .launcher{display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:9px;background:#202326;border-color:#474d51}
    .launcher:is(:hover,[aria-expanded="true"]){border-color:#a8c274}
    .panel{position:absolute;inset:auto 0 40px auto;width:min(310px,calc(100vw - 28px));max-height:min(520px,calc(100dvh - 86px));overflow:auto;
      border:1px solid #3d4247;border-radius:12px;background:#191c1f;box-shadow:0 8px 24px #0006;padding:12px}
    :host([data-placement="left"]) .panel{inset:auto auto 40px 0}
    :host([data-placement="header"]) .panel{inset:40px auto auto 0;width:min(310px,calc(100vw - var(--left) - 12px))}
    .header,.actions,.identity{display:flex;align-items:center;gap:7px;min-width:0}.header,.actions{justify-content:space-between}
    h2,p,dl,dd{margin:0}h2{font-size:1rem}.identity strong{overflow-wrap:anywhere}
    .avatar{height:23px;width:23px;border-radius:50%}.muted,dt{font-size:.85em;color:#b9c0c6}.metric{font-size:1.25rem;color:#e0f4b4;font-weight:650}
    .body{display:grid;gap:8px;margin-top:8px}.body .body{margin:0}.actions{flex-wrap:wrap}
    dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;border-block:1px solid #383d42;padding-block:8px}
    dt{overflow-wrap:anywhere}.actions label{display:flex;align-items:center;gap:6px}
    label{display:grid;gap:4px}select{text-overflow:ellipsis}footer{margin-top:9px}
    details summary{cursor:pointer}.history{display:grid;grid-template-columns:1fr auto;gap:3px 8px;margin-top:6px}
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
  toggle.append(icon);
  toggle.setAttribute('aria-label', 'SchizoSync');
  toggle.title = 'SchizoSync';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'schizosync-panel');
  const panel = node('section', '', 'panel');
  panel.hidden = true;
  panel.id = 'schizosync-panel';
  panel.setAttribute('aria-label', 'SchizoSync');
  const heading = node('div', '', 'header');
  const close = node('button', '×');
  close.setAttribute('aria-label', 'Fechar');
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

  let placement = 'auto';
  let placementFrame = 0;

  function headerPosition() {
    if (innerWidth < 720) return null;
    const header = document.querySelector(
      location.hostname === 'studio.youtube.com' ? 'ytcp-header' : 'ytd-masthead',
    );
    const mark = header?.querySelector(
      '#logo, #logo-link, #logo-icon, #logo-img, ytcp-logo, ytd-topbar-logo-renderer',
    );
    const logo = mark?.closest('a, button') || mark;
    if (!logo) return null;
    const bounds = logo.getBoundingClientRect();
    const left = Math.ceil(bounds.right + 10);
    const top = Math.round(bounds.top + (bounds.height - 32) / 2);
    if (!bounds.width || !bounds.height || left + 322 > innerWidth || top < 4) return null;
    for (const x of [left, left + 16, left + 31]) {
      for (const y of [top, top + 16, top + 31]) {
        const item = document.elementsFromPoint(x, y).find((element) => element !== container);
        if (
          !item ||
          !header.contains(item) ||
          item.closest(
            'button, a, input, select, [role="button"], [role="search"], #search, #center, #end',
          )
        ) {
          return null;
        }
      }
    }
    return { left, top };
  }

  function updatePlacement() {
    const header = placement === 'auto' ? headerPosition() : null;
    container.dataset.placement = header ? 'header' : placement === 'left' ? 'left' : 'right';
    if (header) {
      container.style.setProperty('--left', header.left + 'px');
      container.style.setProperty('--top', header.top + 'px');
    }
  }

  function schedulePlacement() {
    cancelAnimationFrame(placementFrame);
    placementFrame = requestAnimationFrame(updatePlacement);
  }

  void send({ action: 'placement' }).then((result) => {
    if (result.ok) {
      placement = result.placement || 'auto';
      schedulePlacement();
    }
  });
  extension.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== extension.runtime.id || message?.action !== 'placementChanged') return;
    placement = message.placement || 'auto';
    schedulePlacement();
  });
  window.addEventListener('resize', schedulePlacement);
  window.addEventListener('yt-navigate-finish', schedulePlacement);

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
    if (Number.isFinite(data.views) && data.processedFrom && data.processedUntil) {
      const number = new Intl.NumberFormat('pt-BR');
      const formatHours = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
      const totals = node('dl');
      const pairs = [
        ['Visualizações', number.format(data.views)],
        [
          'Horas assistidas',
          Number.isFinite(data.watchMinutes) ? formatHours.format(data.watchMinutes / 60) : null,
        ],
        [
          'Inscritos líquidos',
          Number.isFinite(data.netSubscribers)
            ? new Intl.NumberFormat('pt-BR', { signDisplay: 'exceptZero' }).format(
                data.netSubscribers,
              )
            : null,
        ],
        ['Curtidas', Number.isFinite(data.likes) ? number.format(data.likes) : null],
      ];
      for (const [label, value] of pairs) {
        if (value === null) continue;
        const stat = node('div');
        stat.append(node('dt', label), node('dd', value, 'metric'));
        totals.append(stat);
      }
      metrics.append(
        totals,
        node(
          'p',
          'Dados processados de ' +
            date(data.processedFrom) +
            ' a ' +
            date(data.processedUntil) +
            ' (Pacífico).',
          'muted',
        ),
      );
      if (Array.isArray(data.dailyViews) && data.dailyViews.length) {
        const history = node('details');
        const rows = node('div', '', 'history');
        history.append(node('summary', 'Visualizações por dia'), rows);
        for (const day of data.dailyViews) {
          rows.append(node('span', date(day.day)), node('strong', number.format(day.views)));
        }
        metrics.append(history);
      }
    } else {
      metrics.append(
        node('p', 'O YouTube Analytics ainda está processando os dados desse período.'),
      );
    }
    const details = node('details', '', 'muted');
    details.append(
      node('summary', 'Sobre esta consulta'),
      node(
        'p',
        'Período consultado: ' +
          date(data.requestedStart) +
          ' a ' +
          date(data.requestedEnd) +
          ' (Pacífico).',
      ),
      node('p', 'Última consulta: ' + consulted),
    );
    metrics.append(details);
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
    schedulePlacement();
    accountMenu = false;
    invalidate();
    if (!panel.hidden && !document.hidden) void load();
  }

  function setOpen(open, restoreFocus = true) {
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
      if (restoreFocus) toggle.focus();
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
      } else if (!panel.hidden) {
        setOpen(false, false);
      }
    },
    true,
  );
  extension.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes['schizosync-link']) {
      invalidate();
      if (!panel.hidden) void load();
    }
  });
  setInterval(() => {
    changePage();
    if (placement === 'auto') schedulePlacement();
  }, 1000);
})();

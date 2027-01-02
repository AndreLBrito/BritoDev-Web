(() => {
  const extension = globalThis.browser || chrome;
  const core = globalThis.SchizoSyncExtension;
  const requestOrder = core.requests();
  const relatedOrder = core.requests();
  const network = core.platform(location.href);
  if (!network) return;
  const youtube = network === 'YouTube';
  const labels = core.metricLabels(network);
  const accountControls = {
    Instagram:
      'nav a[aria-label="Perfil" i], nav a[aria-label="Profile" i], nav a:has(svg[aria-label="Perfil" i]), nav a:has(svg[aria-label="Profile" i])',
    Facebook:
      '[role="banner"] a[aria-label="Seu perfil" i], [role="banner"] a[aria-label="Your profile" i]',
    TikTok: 'a[data-e2e="view-profile"], a[data-e2e="profile-icon"]',
  };
  const accountButtons = {
    Instagram: '[aria-label="Trocar de conta" i], [aria-label="Switch accounts" i]',
    Facebook:
      '[aria-label="Seu perfil" i], [aria-label="Your profile" i], [aria-label="Configurações da conta" i], [aria-label="Account settings" i]',
    TikTok: '[data-e2e="profile-icon"], [data-e2e="switch-account"]',
  };
  const shortLabels = {
    views: 'Visual.',
    watchMinutes: 'Horas',
    netSubscribers: 'Inscr.',
    likes: 'Curtidas',
    tracked: 'Itens',
    scheduled: 'Agend.',
    failed: 'Falhas',
  };
  const compactNumber = new Intl.NumberFormat('pt-BR', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const number = new Intl.NumberFormat('pt-BR');
  const hours = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const signed = new Intl.NumberFormat('pt-BR', { signDisplay: 'exceptZero' });
  if (!document.body || document.getElementById('schizosync-extension')) return;

  const container = document.createElement('div');
  container.id = 'schizosync-extension';
  const shadow = container.attachShadow({ mode: 'closed' });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host{all:initial;position:fixed;inset:auto 14px 14px auto;z-index:2147483000;color-scheme:dark;color:#f1f5ff;font:13px/1.4 system-ui,sans-serif;direction:ltr}
    :host([data-placement="header"]),:host([data-placement="custom"]){inset:var(--top) auto auto var(--left)}
    :host([data-moving]) .launcher{cursor:move;touch-action:none;user-select:none;border-style:dashed;border-color:#a8c274}
    .launcher img{pointer-events:none}
    :host([data-placement="left"]){inset:auto auto 14px 14px}
    *{box-sizing:border-box} [hidden]{display:none!important} a{color:#dbf5a5}
    button,select{font:inherit;color:inherit;background:#24282c;border:1px solid #454a50;border-radius:7px;padding:5px 8px;max-width:100%}
    button{cursor:pointer} button:disabled{cursor:default;opacity:.55}
    :focus-visible{outline:2px solid #d5f78a;outline-offset:2px}
    .launcher{display:flex;align-items:center;justify-content:center;min-width:32px;height:32px;padding:0 5px;border-radius:9px;background:#202326;border-color:#474d51}
    .bar{display:flex;align-items:center;padding-inline-start:4px}
    .bar-item{display:grid;width:36px;min-width:0;line-height:1.14;padding-inline:3px;border-inline-start:1px solid #454a50;text-align:start}
    .bar-name,.bar-period{font-size:9px;color:#c1c7cc}.bar-value{font-size:11px;font-weight:650;color:#e3f2c9;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .bar-period{width:21px;padding-inline-start:3px;text-align:center}
    :host([data-slots="0"]) .bar{display:none}
    :host([data-slots="1"]) .bar-item:nth-child(n+2),
    :host([data-slots="2"]) .bar-item:nth-child(n+3),
    :host([data-slots="3"]) .bar-item:nth-child(n+4){display:none}
    @media(max-width:639px){.bar{display:none}}
    .launcher:is(:hover,[aria-expanded="true"]){border-color:#a8c274}
    .panel{position:absolute;inset:auto 0 40px auto;width:min(310px,calc(100vw - 28px));max-height:min(520px,calc(100dvh - 86px));overflow:auto;
      border:1px solid #3d4247;border-radius:12px;background:#191c1f;box-shadow:0 8px 24px #0006;padding:12px}
    :host([data-placement="left"]) .panel{inset:auto auto 40px 0}
    :host([data-placement="header"]) .panel,:host([data-placement="custom"]) .panel{
      inset:40px auto auto var(--panel-offset, 0px);max-height:var(--panel-room, 480px)}
    :host([data-above]) .panel{inset:auto auto 40px var(--panel-offset, 0px)}
    .move-toolbar{display:grid;gap:8px}
    footer{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
    .header,.actions,.identity{display:flex;align-items:center;gap:7px;min-width:0}.header,.actions{justify-content:space-between}
    h2,p,dl,dd{margin:0}h2{font-size:1rem}.identity strong{overflow-wrap:anywhere}
    .avatar{height:23px;width:23px;border-radius:50%}.muted,dt{font-size:.85em;color:#b9c0c6}.metric{font-size:1.25rem;color:#e0f4b4;font-weight:650}
    .body{display:grid;gap:8px;margin-top:8px}.body .body{margin:0}.actions{flex-wrap:wrap}
    dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;border-block:1px solid #383d42;padding-block:8px}
    dt{overflow-wrap:anywhere}.actions label{display:flex;align-items:center;gap:6px}
    label{display:grid;gap:4px}select{text-overflow:ellipsis}footer{margin-top:9px}
    .related{display:grid;gap:6px}.related ul{list-style:none;padding:0;margin:0}.related li{display:flex;gap:6px;justify-content:space-between;flex-wrap:wrap;padding:5px 0;border-bottom:1px solid #383d42}
    details summary{cursor:pointer}.history{display:grid;grid-template-columns:1fr auto;gap:3px 8px;margin-top:6px}
  `);
  shadow.adoptedStyleSheets = [style];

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
  const bar = node('span', '', 'bar');
  bar.hidden = true;
  bar.setAttribute('aria-hidden', 'true');
  toggle.append(icon, bar);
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
  heading.append(node('h2', youtube ? 'Métricas do canal' : network + ' · SchizoSync'), close);
  const status = node('p', '', 'muted');
  status.setAttribute('role', 'status');
  const body = node('div', '', 'body');
  const channelLabel = node(
    'label',
    youtube ? 'Canal para consultar nesta aba' : 'Destino para acompanhar nesta aba',
  );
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
  const related = node('div', '', 'related');
  const relatedButton = node('button', 'Ver esta publicação nas outras redes');
  const relatedResult = node('div', '', 'related');
  relatedResult.setAttribute('aria-live', 'polite');
  related.append(relatedButton, relatedResult);
  const footer = node('footer');
  const dashboard = node('a', 'Abrir painel SchizoSync ↗');
  dashboard.target = '_blank';
  dashboard.rel = 'noopener';
  const configure = node('button', 'Configurar vínculo');
  const move = node('button', 'Mover barra');
  const reset = node('button', 'Restaurar posição padrão');
  reset.hidden = true;
  footer.append(dashboard, configure, move, reset);
  const moveToolbar = node('div', '', 'move-toolbar');
  moveToolbar.hidden = true;
  const controls = node('div', '', 'actions');
  const lock = node('button', 'Travar posição');
  const cancel = node('button', 'Cancelar');
  controls.append(lock, cancel);
  const moveStatus = node('p', '', 'muted');
  moveStatus.setAttribute('role', 'status');
  moveToolbar.append(
    node('p', 'Arraste a barra ou use as setas. Depois, trave a posição.'),
    controls,
    moveStatus,
  );
  body.append(status, channelLabel, selectionOrigin, query, metrics, related);
  channelLabel.hidden = query.hidden = true;
  panel.append(heading, body, footer, moveToolbar);
  shadow.append(toggle, panel);
  document.body.append(container);

  let placement = 'auto';
  let selectedMetrics = core.metricSelection(undefined, network);
  let preferredChannel = '';
  let summaryData = null;
  let pending = false;
  let accountIdentity = '';
  let externalTried = false;
  let placementFrame = 0;

  let draftPosition = null;
  let drag = null;

  function pageHeader() {
    return document.querySelector(
      youtube
        ? location.hostname === 'studio.youtube.com'
          ? 'ytcp-header'
          : 'ytd-masthead'
        : '[role="banner"], header, nav',
    );
  }

  function nativeControls(header) {
    return Array.from(
      header.querySelectorAll(
        'button, a[href], input, select, [role="button"], [role="search"], #search-form, yt-searchbox, ytcp-search, ytcp-search-box',
      ),
      (element) => element.getBoundingClientRect(),
    ).filter((rect) => rect.width && rect.height);
  }

  function overlaps(controls, left, top, width) {
    return controls.some(
      (rect) =>
        rect.left < left + width + 4 &&
        rect.right > left - 4 &&
        rect.top < top + 32 &&
        rect.bottom > top,
    );
  }

  function positionAt(left, top) {
    const panelWidth = Math.min(310, innerWidth - 28);
    const panelLeft = Math.max(14, Math.min(left, innerWidth - panelWidth - 14));
    const above = top > innerHeight - top - 32;
    const room = above ? top - 52 : innerHeight - top - 52;
    container.style.setProperty('--left', left + 'px');
    container.style.setProperty('--top', top + 'px');
    container.style.setProperty('--panel-offset', panelLeft - left + 'px');
    container.style.setProperty('--panel-room', Math.min(520, Math.max(100, room)) + 'px');
    container.toggleAttribute('data-above', above);
  }

  function movementBounds() {
    return {
      width: Math.max(1, innerWidth),
      height: Math.max(1, innerHeight - toggle.offsetHeight),
    };
  }

  function screenPosition(position) {
    const bounds = movementBounds();
    return {
      left: Math.min(position.x * bounds.width, Math.max(0, innerWidth - toggle.offsetWidth)),
      top: position.y * bounds.height,
    };
  }

  function normalizedPosition(left, top) {
    const bounds = movementBounds();
    const fraction = (pixels, size) => Math.max(0, Math.min(1, pixels / size));
    return { x: fraction(left, bounds.width), y: fraction(top, bounds.height) };
  }

  function updatePlacement() {
    const custom = draftPosition || (typeof placement === 'object' ? placement : null);
    if (custom) {
      container.dataset.slots = '';
      const point = screenPosition(custom);
      container.dataset.placement = 'custom';
      positionAt(point.left, point.top);
      return;
    }

    const header = placement === 'auto' ? pageHeader() : null;
    if (header) {
      const matches = header.querySelectorAll(
        youtube
          ? '#logo, #logo-link, #logo-icon, #logo-img, ytcp-logo, ytd-topbar-logo-renderer'
          : 'a[aria-label="Facebook" i], a[aria-label="Instagram" i], [data-e2e="tiktok-logo"], a[href="/"] svg[aria-label="Instagram" i], a[href="/"] svg[aria-label="TikTok" i]',
      );
      const logo = Array.from(matches, (mark) => mark.closest('a, button') || mark)
        .map((mark) => mark.getBoundingClientRect())
        .find(
          (rect) =>
            rect.width &&
            rect.height &&
            rect.top >= 0 &&
            rect.top < 150 &&
            rect.right < innerWidth / 2,
        );
      if (logo) {
        const left = Math.ceil(logo.right + 8);
        const top = Math.max(4, Math.round(logo.top + (logo.height - 32) / 2));
        const controls = nativeControls(header);
        const count = bar.hidden || innerWidth < 640 ? 0 : bar.childElementCount - 1;
        for (let slots = count; slots >= 0; slots--) {
          const width = slots ? 57 + 36 * slots : 32;
          if (left + width + 12 > innerWidth || overlaps(controls, left, top, width)) continue;
          container.dataset.slots = String(slots);
          container.dataset.placement = 'header';
          positionAt(left, top);
          return;
        }
      }
    }

    container.dataset.slots = '';
    container.dataset.placement = placement === 'left' ? 'left' : 'right';
    container.removeAttribute('data-above');
  }

  function setMoveMode(open) {
    container.toggleAttribute('data-moving', open);
    moveToolbar.hidden = !open;
    body.hidden = footer.hidden = heading.hidden = open;
    moveStatus.textContent = '';
    if (open) {
      toggle.title = 'Arraste para mover a barra';
      toggle.focus();
    } else {
      renderBar();
      move.focus();
    }
    schedulePlacement();
  }

  function startMove() {
    const rect = toggle.getBoundingClientRect();
    container.dataset.slots = '';
    const expandedWidth = toggle.offsetWidth;
    // Keep the grab area in place when a compact header expands into the movable bar.
    draftPosition = normalizedPosition(Math.min(rect.left, innerWidth - expandedWidth), rect.top);
    setMoveMode(true);
  }

  function cancelMove() {
    draftPosition = drag = null;
    setMoveMode(false);
  }

  async function savePlacement(value) {
    lock.disabled = cancel.disabled = reset.disabled = true;
    const result = await send({ action: 'setPlacement', placement: value });
    lock.disabled = cancel.disabled = reset.disabled = false;
    if (!result.ok) {
      moveStatus.textContent = 'Não foi possível salvar a posição.';
      if (!draftPosition) status.textContent = moveStatus.textContent;
      return;
    }
    placement = value;
    reset.hidden = value === 'auto';
    if (draftPosition) cancelMove();
    else schedulePlacement();
  }

  function schedulePlacement() {
    cancelAnimationFrame(placementFrame);
    placementFrame = requestAnimationFrame(updatePlacement);
  }

  function applyPreferences(options, linkChanged = false) {
    const channelChanged = preferredChannel !== options.channel;
    const shouldLoad = !selectedMetrics.length && options.metrics.length;
    placement = options.placement;
    reset.hidden = placement === 'auto';
    selectedMetrics = options.metrics;
    preferredChannel = options.channel;
    if (channelChanged || linkChanged) invalidate();
    renderBar();
    if (channelChanged || linkChanged || shouldLoad || !summaryData) void loadIfNeeded();
  }

  extension.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== extension.runtime.id || message?.action !== 'preferencesChanged') return;
    if (message.linkChanged) invalidate();
    void send({ action: 'preferences' }).then((result) => {
      if (result.ok) applyPreferences(result, message.linkChanged);
    });
  });
  window.addEventListener('resize', schedulePlacement);
  window.addEventListener('yt-navigate-finish', schedulePlacement);

  let href = location.href;
  let manual = '';
  let accountMenu = false;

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
    network_unavailable: 'Esta rede ainda não está disponível neste ambiente do SchizoSync.',
    publication_access:
      'Nas opções, desvincule e vincule novamente com a permissão de consultar publicações nas redes.',
  };

  function currentAccount() {
    if (!youtube) {
      const managedPage =
        location.hostname === 'business.facebook.com'
          ? core.accountReference(network, location.href)
          : '';
      if (managedPage) return { avatar: '', channel: managedPage };
      for (const anchor of document.querySelectorAll(accountControls[network])) {
        if (!anchor.getClientRects().length) continue;
        const channel = core.accountReference(
          network,
          anchor.href || anchor.closest('a[href]')?.href,
        );
        if (channel) return { avatar: '', channel };
      }
      return { avatar: '', channel: '' };
    }
    if (location.hostname !== 'www.youtube.com') return { avatar: '', channel: '' };
    const image = document.querySelector('#avatar-btn img');
    const avatar = image?.currentSrc || image?.src || '';
    const own = document.querySelector('ytd-active-account-header-renderer a[href^="/channel/"]');
    const guide = Array.from(
      document.querySelectorAll('ytd-guide-entry-renderer a[href^="/channel/"]'),
    ).find((anchor) =>
      /^(seu canal|your channel|tu canal)$/i.test(
        anchor.getAttribute('title') || anchor.textContent.trim(),
      ),
    );
    const link = own?.getClientRects().length ? own : guide;
    return { avatar, channel: core.accountChannel(link?.href) };
  }

  function metricValues(data) {
    if (!youtube) return { tracked: data.tracked, scheduled: data.scheduled, failed: data.failed };
    return {
      views: data.views,
      watchMinutes: Number.isFinite(data.watchMinutes) ? data.watchMinutes / 60 : null,
      netSubscribers: data.netSubscribers,
      likes: data.likes,
    };
  }

  function renderBar() {
    bar.replaceChildren();
    if (summaryData) {
      for (const [key, value] of Object.entries(metricValues(summaryData))) {
        if (!selectedMetrics.includes(key) || !Number.isFinite(value)) continue;
        const item = node('span', '', 'bar-item');
        const prefix = key === 'netSubscribers' && value > 0 ? '+' : '';
        const suffix = key === 'watchMinutes' ? ' h' : '';
        item.title =
          labels[key] + (youtube ? ' · ' + summaryData.days + ' dias' : ' · No SchizoSync');
        item.append(
          node('span', shortLabels[key], 'bar-name'),
          node('strong', prefix + compactNumber.format(value) + suffix, 'bar-value'),
        );
        bar.append(item);
      }
    }
    bar.hidden = !bar.childElementCount;
    if (!bar.hidden) {
      bar.append(node('span', youtube ? summaryData.days + ' d' : '', 'bar-period'));
      const values = Array.from(
        bar.querySelectorAll('.bar-item'),
        (item) => item.title + ' ' + item.querySelector('strong').textContent,
      );
      toggle.setAttribute(
        'aria-label',
        'SchizoSync · ' + summaryData.title + ' · ' + values.join(', '),
      );
      toggle.title =
        summaryData.title + (youtube ? ' · ' + summaryData.days + ' dias' : ' · No SchizoSync');
    } else {
      toggle.setAttribute('aria-label', 'SchizoSync');
      toggle.title = 'SchizoSync';
    }
    if (draftPosition) toggle.title = 'Arraste para mover a barra';
    schedulePlacement();
  }

  function resetMetrics() {
    summaryData = null;
    renderBar();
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
    summaryData = data;
    renderBar();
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
      const totals = node('dl');
      for (const [key, value] of Object.entries(metricValues(data))) {
        if (!Number.isFinite(value)) continue;
        const format = key === 'watchMinutes' ? hours : key === 'netSubscribers' ? signed : number;
        const stat = node('div');
        stat.append(node('dt', labels[key]), node('dd', format.format(value), 'metric'));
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

  function renderDestination(destination) {
    summaryData = destination;
    renderBar();
    const heading = destination.profile
      ? destination.title + ' · ' + destination.profile
      : destination.title;
    const totals = node('dl');
    for (const [key, value] of Object.entries(metricValues(destination))) {
      const stat = node('div');
      stat.append(
        node('dt', labels[key]),
        node('dd', Number.isFinite(value) ? number.format(value) : 'Indisponível', 'metric'),
      );
      totals.append(stat);
    }
    metrics.replaceChildren(
      node('strong', heading),
      totals,
      node('p', 'Dados do SchizoSync · Todas as publicações registradas neste destino.', 'muted'),
      node('p', 'Métricas da rede: Indisponíveis.', 'muted'),
    );
  }

  async function loadDestination(ticket, url) {
    const identity = currentAccount().channel;
    externalTried = true;
    const linked = await send({ action: 'destinations' });
    if (!usable(ticket, url)) return;
    if (identity !== currentAccount().channel) {
      detectAccount();
      return;
    }
    if (!linked.ok) {
      status.textContent = messages[linked.reason] || messages.server;
      return;
    }
    origin = linked.origin;
    dashboard.hidden = false;
    dashboard.href = origin + '/pt-br/social-manager/';
    configure.hidden = true;
    const active = core.accountMatch(network, identity, linked.destinations);
    const saved =
      !active && !manual ? (await send({ action: 'tabDestination', identity })).channel : '';
    if (!usable(ticket, url) || identity !== currentAccount().channel) return;
    const destination = linked.destinations.find(
      (entry) => entry.id === (active || manual || saved),
    );
    channelLabel.hidden = !!active;
    channelSelect.replaceChildren(new Option('Selecione um destino do SchizoSync', ''));
    for (const entry of linked.destinations)
      channelSelect.add(
        new Option(entry.title + (entry.profile ? ' · ' + entry.profile : ''), entry.id),
      );
    channelSelect.value = destination?.id || '';
    if (!destination) {
      status.textContent = linked.destinations.length
        ? 'Selecione o destino desta aba. Use o nome @ da conta no SchizoSync para facilitar a identificação.'
        : 'Cadastre um destino de ' + network + ' em Perfis e canais no SchizoSync.';
      return;
    }
    status.textContent = '';
    selectionOrigin.textContent = active
      ? 'Conta desta aba identificada'
      : 'Destino escolhido nesta aba';
    query.hidden = false;
    refresh.disabled = false;
    renderDestination(destination);
  }

  let origin = '';
  const stateLabels = {
    draft: 'Rascunho',
    planned: 'Planejado',
    sent: 'Enviado',
    scheduled: 'Agendado na rede',
    published: 'Publicado',
    unconfirmed: 'Aguardando confirmação',
    failed: 'Falha',
  };

  function resetRelated() {
    relatedOrder.cancel();
    relatedResult.replaceChildren();
    relatedButton.disabled = false;
    related.hidden = !core.postReference(network, location.href);
  }

  async function loadRelated() {
    const url = location.href;
    if (!core.postReference(network, url)) return;
    const ticket = relatedOrder.begin();
    relatedButton.disabled = true;
    relatedResult.textContent = 'Procurando publicação vinculada…';
    const result = await send({ action: 'related' });
    if (!relatedOrder.accepts(ticket) || url !== location.href || document.hidden) return;
    relatedButton.disabled = false;
    if (!result.ok) {
      relatedResult.textContent =
        result.reason === 'missing'
          ? 'Nenhum vínculo único encontrado. Registre o link da publicação no Editor do SchizoSync.'
          : result.reason === 'plan'
            ? messages.publication_access
            : messages[result.reason] || messages.server;
      return;
    }
    const data = result.data;
    const list = node('ul');
    for (const entry of Array.isArray(data.destinations) ? data.destinations : []) {
      if (!core.networks.includes(entry.network)) continue;
      const item = node('li');
      item.append(
        node('strong', entry.network),
        node('span', stateLabels[entry.state] || 'Indisponível'),
      );
      if (core.postReference(entry.network, entry.url)) {
        const link = node('a', 'Abrir ↗');
        link.href = entry.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        item.append(link);
      }
      list.append(item);
    }
    relatedResult.replaceChildren(node('strong', data.title), list);
    const host = core.backendOrigin(result.origin || origin);
    if (host && core.destinationId(data.id)) {
      const link = node('a', 'Abrir publicação no SchizoSync ↗');
      link.href = host + '/pt-br/social-manager/#post-' + data.id;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      relatedResult.append(link);
    }
  }

  function usable(ticket, url) {
    return (
      requestOrder.accepts(ticket) && url === location.href && !document.hidden && !accountMenu
    );
  }

  function shouldLoad() {
    if (document.hidden || accountMenu) return false;
    if (!panel.hidden) return true;
    if (!youtube)
      return !!(selectedMetrics.length && (!externalTried || manual || currentAccount().channel));
    const account = currentAccount();
    return !!(
      selectedMetrics.length &&
      (core.studioChannel(location.href) || account.channel || core.avatarKey(account.avatar))
    );
  }

  function loadIfNeeded() {
    if (!pending && shouldLoad()) return load();
  }

  async function load() {
    if (!shouldLoad()) return;
    const ticket = requestOrder.begin();
    const url = location.href;
    pending = true;
    resetMetrics();
    status.textContent = 'Consultando o SchizoSync…';
    channelLabel.hidden = dashboard.hidden = true;
    configure.hidden = false;
    try {
      if (!youtube) return await loadDestination(ticket, url);
      const account = currentAccount();
      const linked = await send({
        action: 'channels',
        identify: !account.channel && !!core.avatarKey(account.avatar),
      });
      if (!usable(ticket, url)) return;
      if (!linked.ok) {
        status.textContent = messages[linked.reason] || messages.server;
        return;
      }
      dashboard.hidden = false;
      origin = linked.origin;
      dashboard.href = origin + '/pt-br/social-manager/#youtube';
      configure.hidden = true;
      const studio = core.studioChannel(url);
      if (core.avatarKey(currentAccount().avatar) !== core.avatarKey(account.avatar)) {
        detectAccount();
        return;
      }
      const active = account.channel || core.avatarChannel(account.avatar, linked.channels);
      const saved =
        !studio && !active && !manual && core.avatarKey(account.avatar)
          ? (await send({ action: 'tabChannel', avatar: account.avatar })).channel
          : '';
      if (!usable(ticket, url)) return;
      const id =
        studio ||
        active ||
        [manual, saved, preferredChannel].find((candidate) =>
          linked.channels.some((channel) => channel.id === candidate && channel.allowed),
        ) ||
        '';
      if (!studio) {
        channelLabel.hidden = !!active;
        channelSelect.replaceChildren(new Option('Selecione um canal autorizado', ''));
        for (const channel of linked.channels) {
          const option = new Option(
            channel.title + (channel.allowed ? '' : ' · limite do plano'),
            channel.id,
          );
          option.disabled = !channel.allowed;
          channelSelect.add(option);
        }
        channelSelect.value = id;
      }
      if (!id) {
        status.textContent = linked.channels.length
          ? 'Selecione o canal que quer consultar nesta aba ou confira o canal no menu da conta do YouTube.'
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
        : active
          ? 'Canal ativo no YouTube'
          : manual || saved
            ? 'Canal escolhido nesta aba'
            : 'Canal padrão da extensão';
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
    } finally {
      if (requestOrder.accepts(ticket)) pending = false;
    }
  }

  function invalidate() {
    manual = '';
    pending = false;
    requestOrder.cancel();
    resetMetrics();
    resetRelated();
    externalTried = false;
    channelLabel.hidden = true;
    if (!panel.hidden) status.textContent = 'Confira o canal antes de consultar as métricas.';
  }

  function changePage() {
    if (href === location.href) return;
    href = location.href;
    schedulePlacement();
    accountMenu = false;
    invalidate();
    void loadIfNeeded();
  }

  function detectAccount() {
    if (document.hidden || (youtube && location.hostname !== 'www.youtube.com')) return;
    const account = currentAccount();
    const key = youtube ? core.avatarKey(account.avatar) : account.channel;
    if (key === accountIdentity) return;
    accountIdentity = key;
    accountMenu = false;
    invalidate();
    void loadIfNeeded();
  }

  function setOpen(open, restoreFocus = true) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      accountMenu = false;
      changePage();
      if (!summaryData) void loadIfNeeded();
      close.focus();
    } else if (restoreFocus) {
      toggle.focus();
    }
  }

  move.addEventListener('click', startMove);
  cancel.addEventListener('click', cancelMove);
  reset.addEventListener('click', () => void savePlacement('auto'));
  lock.addEventListener('click', () => {
    if (draftPosition) void savePlacement(draftPosition);
  });
  toggle.addEventListener('pointerdown', (event) => {
    if (!draftPosition || lock.disabled || event.button !== 0) return;
    const rect = toggle.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
    toggle.setPointerCapture(event.pointerId);
  });
  toggle.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    draftPosition = normalizedPosition(event.clientX - drag.x, event.clientY - drag.y);
    moveStatus.textContent = '';
    schedulePlacement();
  });
  toggle.addEventListener('lostpointercapture', () => {
    drag = null;
  });
  toggle.addEventListener('keydown', (event) => {
    if (!draftPosition || lock.disabled) return;
    const step = event.shiftKey ? 32 : 8;
    const offsets = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const { left, top } = screenPosition(draftPosition);
    draftPosition = normalizedPosition(left + offset[0], top + offset[1]);
    schedulePlacement();
  });
  toggle.addEventListener('click', () => {
    if (!draftPosition) setOpen(panel.hidden);
  });
  close.addEventListener('click', () => setOpen(false));
  shadow.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    if (draftPosition) {
      if (!lock.disabled) cancelMove();
    } else setOpen(false);
  });
  relatedButton.addEventListener('click', () => void loadRelated());
  periodLabel.hidden = !youtube;
  channelSelect.addEventListener('change', () => {
    manual = channelSelect.value;
    const { avatar, channel } = currentAccount();
    void send(
      youtube
        ? { action: 'tabChannel', avatar, channel: manual }
        : { action: 'tabDestination', identity: channel, channel: manual },
    );
    void load();
  });
  period.addEventListener('change', () => void load());
  refresh.addEventListener('click', () => void load());
  configure.addEventListener('click', () => void send({ action: 'options' }));
  window.addEventListener('yt-navigate-start', invalidate);
  window.addEventListener('yt-navigate-finish', () => {
    if (href !== location.href) changePage();
    else if (!summaryData) void loadIfNeeded();
  });
  window.addEventListener('popstate', changePage);
  window.addEventListener('pageshow', changePage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) invalidate();
    else void loadIfNeeded();
  });
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element) || event.target === container || draftPosition) return;
      if (!youtube) {
        if (event.target.closest(accountButtons[network])) {
          void send({ action: 'tabDestination', identity: currentAccount().channel, channel: '' });
          invalidate();
        }
        if (!panel.hidden) setOpen(false, false);
        return;
      }
      if (event.target.closest('ytd-account-item-renderer, ytcp-account-menu')) {
        accountMenu = true;
        const { avatar } = currentAccount();
        void send({ action: 'tabChannel', avatar, channel: '' });
        invalidate();
      } else if (event.target.closest('#avatar-btn, ytcp-header #avatar')) {
        accountMenu = !accountMenu;
        if (accountMenu) invalidate();
        else void loadIfNeeded();
      } else if (accountMenu && !event.target.closest('ytd-multi-page-menu-renderer')) {
        accountMenu = false;
        void loadIfNeeded();
      } else if (!panel.hidden && !accountMenu) {
        setOpen(false, false);
      }
    },
    true,
  );
  setInterval(() => {
    changePage();
    detectAccount();
    if (!document.hidden && (placement === 'auto' || typeof placement === 'object'))
      schedulePlacement();
  }, 1000);
  setInterval(() => void loadIfNeeded(), 300000);
  accountIdentity = youtube ? core.avatarKey(currentAccount().avatar) : currentAccount().channel;
  resetRelated();
  void send({ action: 'preferences' }).then((result) => {
    if (result.ok) applyPreferences(result);
    else void loadIfNeeded();
  });
})();

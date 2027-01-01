const extension = globalThis.browser || chrome;
const core = globalThis.SchizoSyncExtension;
const input = document.querySelector('#origin');
const code = document.querySelector('#code');
const form = document.querySelector('form');
const pairing = document.querySelector('#open-pairing');
const connected = document.querySelector('#connected');
const connection = document.querySelector('#connection');
const channels = document.querySelector('#channels');
const barChannel = document.querySelector('#bar-channel');
const barChannelKey = 'schizosync-bar-channel';
const dashboard = document.querySelector('#dashboard');
const status = document.querySelector('#status');
const pair = document.querySelector('#pair');
const pairCode = document.querySelector('#pair-code');
const disconnect = document.querySelector('#disconnect');

async function send(message) {
  try {
    return await extension.runtime.sendMessage(message);
  } catch {
    return { ok: false, reason: 'network' };
  }
}

function updatePairingLink() {
  const origin = core.backendOrigin(input.value);
  if (origin) pairing.href = origin + '/extensao/vincular';
  else pairing.removeAttribute('href');
}
input.addEventListener('input', updatePairingLink);
updatePairingLink();

async function initialize() {
  const link = await send({ action: 'status' });
  if (!link.ok || !link.origin) {
    form.hidden = false;
    connected.hidden = true;
    return;
  }
  input.value = link.origin;
  updatePairingLink();
  form.hidden = true;
  connected.hidden = false;
  dashboard.href = link.origin + '/pt-br/social-manager/#youtube';
  connection.textContent = link.origin;
  const current = await send({ action: 'channels' });
  const stored = await extension.storage.local.get(barChannelKey);
  barChannel.replaceChildren(new Option('Escolher em cada aba', ''));
  for (const channel of current.ok ? current.channels.filter((item) => item.allowed) : []) {
    barChannel.add(new Option(channel.title, channel.id));
  }
  barChannel.value = Array.from(barChannel.options).some(
    (option) => option.value === stored[barChannelKey],
  )
    ? stored[barChannelKey]
    : '';
  barChannel.disabled = !current.ok;
  channels.textContent = current.ok
    ? current.channels.filter((channel) => channel.allowed).length +
      ' canais do YouTube disponíveis. ' +
      (current.publications
        ? 'Consulta de publicações multirrede autorizada.'
        : 'Para consultar publicações multirrede, desvincule e vincule com a permissão de consulta.')
    : current.reason === 'session'
      ? 'O vínculo expirou ou foi revogado. Desvincule e vincule novamente.'
      : 'O painel não pôde confirmar os canais agora.';
}

function readApprovedCode(expectedUrl) {
  if (location.href !== expectedUrl) return null;
  const issue = document.querySelector('#issue');
  const label = document.querySelector('#code-label');
  const field = document.querySelector('#code');
  if (!issue || !label || !field) return null;
  issue.textContent = 'Autorizar extensão';
  if (issue.previousElementSibling?.matches('p')) {
    issue.previousElementSibling.textContent =
      'Autorize a extensão a consultar as métricas dos seus canais vinculados, usando esta sessão do SchizoSync.';
  }

  return new Promise((resolve) => {
    const observer = new MutationObserver(read);
    const timeout = setTimeout(() => finish(null), 5 * 60 * 1000);

    function finish(value) {
      observer.disconnect();
      clearTimeout(timeout);
      resolve(value);
    }

    function read() {
      if (label.hidden || !/^[A-Za-z0-9_-]{22}$/.test(field.value)) return;
      label.hidden = true;
      const result = document.querySelector('#result');
      if (result) result.textContent = 'Concluindo o vínculo com a extensão…';
      finish(field.value);
    }

    observer.observe(label, { attributeFilter: ['hidden'] });
    read();
  });
}

function waitForApproval(tabId, url) {
  return new Promise((resolve) => {
    let reading = false;
    const timeout = setTimeout(() => finish(null), 5 * 60 * 1000);

    function finish(value) {
      clearTimeout(timeout);
      extension.tabs.onUpdated.removeListener(onUpdated);
      extension.tabs.onRemoved.removeListener(onRemoved);
      resolve(value);
    }

    async function check(tab) {
      if (reading || tab.status !== 'complete' || tab.url !== url) return;
      reading = true;
      try {
        const [result] = await extension.scripting.executeScript({
          target: { tabId },
          func: readApprovedCode,
          args: [url],
        });
        finish(result?.result ?? null);
      } catch {
        finish(null);
      }
    }

    function onUpdated(id, change, tab) {
      if (id === tabId && change.status === 'complete') void check(tab);
    }

    function onRemoved(id) {
      if (id === tabId) finish(null);
    }

    extension.tabs.onUpdated.addListener(onUpdated);
    extension.tabs.onRemoved.addListener(onRemoved);
    void extension.tabs.get(tabId).then(check, () => finish(null));
  });
}

async function link(manual = false) {
  const origin = core.backendOrigin(input.value);
  let value = manual ? code.value.trim() : '';
  if (!origin || (manual && !/^[A-Za-z0-9_-]{22}$/.test(value))) {
    status.textContent = manual
      ? 'Confira o endereço HTTPS e o código gerado no painel.'
      : 'Confira o endereço HTTPS do SchizoSync.';
    return;
  }
  pair.disabled = pairCode.disabled = true;
  status.textContent = '';
  let approvalTab;
  try {
    const allowed = await extension.permissions.request({
      origins: ['https://' + new URL(origin).hostname + '/*'],
    });
    if (!allowed) {
      status.textContent = 'Para vincular, permita o acesso ao endereço do SchizoSync.';
      return;
    }
    const url = origin + '/extensao/vincular';
    if (!manual) {
      approvalTab = await extension.tabs.create({ url });
      status.textContent = 'Confirme o vínculo na aba do SchizoSync.';
      value = await waitForApproval(approvalTab.id, url);
      if (!value) {
        status.textContent = 'Autorização não concluída. Tente novamente ou use um código.';
        return;
      }
    }
    const result = await send({ action: 'pair', origin, code: value });
    if (!result.ok) {
      status.textContent =
        result.reason === 'session'
          ? 'Autorização expirada ou já usada. Tente vincular novamente.'
          : 'Confira se o SchizoSync está aberto e se o certificado funciona no navegador.';
      return;
    }
    code.value = '';
    status.textContent = 'Extensão vinculada. Abra o YouTube, Instagram, Facebook ou TikTok.';
    await initialize();
    if (approvalTab) {
      const tab = await extension.tabs.get(approvalTab.id).catch(() => null);
      if (tab?.url === url) await extension.tabs.remove(approvalTab.id).catch(() => {});
    }
  } catch {
    status.textContent = 'Não foi possível abrir a autorização. Tente novamente ou use um código.';
  } finally {
    pair.disabled = pairCode.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void link();
});
pairCode.addEventListener('click', () => void link(true));

disconnect.addEventListener('click', async () => {
  disconnect.disabled = true;
  const result = await send({ action: 'disconnect' });
  disconnect.disabled = false;
  status.textContent = result.ok
    ? result.revoked
      ? 'Extensão desvinculada.'
      : 'Vínculo local removido. Para revogar no servidor, acesse a página de vínculo no SchizoSync.'
    : 'Não foi possível desvincular. Tente novamente.';
  await initialize();
});
function savePreference(key, value) {
  void extension.storage.local.set({ [key]: value }).catch(() => {
    status.textContent = 'Não foi possível salvar a preferência.';
  });
}

barChannel.addEventListener('change', () => savePreference(barChannelKey, barChannel.value));

const network = document.querySelector('#network');
const metricsField = document.querySelector('#bar-metrics');
const placement = document.querySelector('#placement');
const preferenceOrder = core.requests();

function showPlacement(value) {
  const saved = core.barPlacement(value);
  const custom = typeof saved === 'object';
  placement.querySelector('[value="custom"]').hidden = !custom;
  placement.value = custom ? 'custom' : saved;
}

async function loadPreferences() {
  const ticket = preferenceOrder.begin();
  const name = network.value;
  const metricsKey = core.preferenceKey('bar-metrics', name);
  const placementKey = core.preferenceKey('placement', name);
  const stored = await extension.storage.local.get([metricsKey, placementKey]);
  if (!preferenceOrder.accepts(ticket)) return;
  const selected = core.metricSelection(stored[metricsKey], name);
  const inputs = Object.entries(core.metricLabels(name)).map(([value, label]) => {
    const row = document.createElement('label');
    const field = document.createElement('input');
    field.type = 'checkbox';
    field.value = value;
    field.checked = selected.includes(value);
    row.append(field, label);
    return row;
  });
  const legend = metricsField.querySelector('legend');
  metricsField.replaceChildren(legend, ...inputs);
  showPlacement(stored[placementKey]);
}

network.addEventListener('change', () => void loadPreferences());
metricsField.addEventListener('change', () => {
  const metrics = Array.from(
    metricsField.querySelectorAll('input:checked'),
    (input) => input.value,
  );
  savePreference(core.preferenceKey('bar-metrics', network.value), metrics);
});
placement.addEventListener('change', () =>
  savePreference(core.preferenceKey('placement', network.value), placement.value),
);
extension.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (
    changes[core.preferenceKey('placement', network.value)] ||
    changes[core.preferenceKey('bar-metrics', network.value)]
  )
    void loadPreferences();
});
void loadPreferences();
void initialize();

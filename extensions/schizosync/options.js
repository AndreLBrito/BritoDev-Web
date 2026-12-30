const extension = globalThis.browser || chrome;
const core = globalThis.SchizoSyncExtension;
const input = document.querySelector('#origin');
const code = document.querySelector('#code');
const form = document.querySelector('form');
const pairing = document.querySelector('#open-pairing');
const connected = document.querySelector('#connected');
const connection = document.querySelector('#connection');
const channels = document.querySelector('#channels');
const dashboard = document.querySelector('#dashboard');
const status = document.querySelector('#status');
const pair = document.querySelector('#pair');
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
  channels.textContent = current.ok
    ? current.channels.filter((channel) => channel.allowed).length +
      ' canais disponíveis para consulta.'
    : current.reason === 'session'
      ? 'O vínculo expirou ou foi revogado. Desvincule e gere um novo código.'
      : 'O painel não pôde confirmar os canais agora.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const origin = core.backendOrigin(input.value);
  const value = code.value.trim();
  if (!origin || !/^[A-Za-z0-9_-]{22}$/.test(value)) {
    status.textContent = 'Confira o endereço HTTPS e o código gerado no painel.';
    return;
  }
  pair.disabled = true;
  status.textContent = '';
  try {
    const allowed = await extension.permissions.request({
      origins: ['https://' + new URL(origin).hostname + '/*'],
    });
    if (!allowed) {
      status.textContent = 'Para vincular, permita o acesso ao endereço do SchizoSync.';
      return;
    }
    const result = await send({ action: 'pair', origin, code: value });
    if (!result.ok) {
      status.textContent =
        result.reason === 'session'
          ? 'Código expirado, usado ou inválido. Gere outro no painel.'
          : 'Confira se o SchizoSync está aberto e se o endereço e o certificado funcionam no navegador.';
      return;
    }
    code.value = '';
    status.textContent = 'Extensão vinculada. Abra o YouTube ou o YouTube Studio.';
    await initialize();
  } catch {
    status.textContent = 'O navegador não conseguiu solicitar a permissão do endereço.';
  } finally {
    pair.disabled = false;
  }
});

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
void initialize();

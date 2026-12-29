const allowedEvents = new Set(['cta_click', 'contact_form_submit']);

function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}

function requiredText(formData, field, maxLength) {
  const value = formData.get(field)?.toString().trim() ?? '';
  return value.length > 0 && value.length <= maxLength ? value : null;
}

async function registerEvent(request) {
  try {
    const event = await request.json();
    if (!allowedEvents.has(event.name)) {
      return jsonResponse({ ok: false }, 400);
    }

    console.log(
      JSON.stringify({
        type: 'analytics',
        name: event.name,
        properties: event.properties ?? {},
        occurredAt: new Date().toISOString(),
      }),
    );
    return new Response(null, { status: 204 });
  } catch {
    return jsonResponse({ ok: false }, 400);
  }
}

async function sendContact(request) {
  const formData = await request.formData();
  if (formData.get('company')) {
    return jsonResponse({ ok: true });
  }

  const name = requiredText(formData, 'name', 100);
  const email = requiredText(formData, 'email', 160);
  const demandType = requiredText(formData, 'demandType', 100);
  const problem = requiredText(formData, 'problem', 4000);
  const deadline = formData.get('deadline')?.toString().trim() ?? '';
  const validEmail = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!name || !validEmail || !demandType || !problem || deadline.length > 200) {
    return jsonResponse({ ok: false, message: 'Dados inválidos.' }, 400);
  }

  const outbound = new FormData();
  outbound.set('Nome', name);
  outbound.set('E-mail', email);
  outbound.set('Tipo de demanda', demandType);
  outbound.set('Descrição do problema', problem);
  if (deadline) outbound.set('Prazo', deadline);
  const response = await fetch('https://shipmyform.com/to/contato@britodev.com.br', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      origin: 'https://britodev.com.br',
      referer: 'https://britodev.com.br/pt-br/',
    },
    body: outbound,
  });

  if (!response.ok) {
    return jsonResponse({ ok: false, message: 'Falha no envio.' }, 502);
  }

  console.log(
    JSON.stringify({
      type: 'analytics',
      name: 'contact_form_submit',
      properties: { demandType, status: 'success' },
      occurredAt: new Date().toISOString(),
    }),
  );
  return jsonResponse({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/api/events') {
      return registerEvent(request);
    }

    if (request.method === 'POST' && url.pathname === '/api/contact') {
      return sendContact(request);
    }

    return env.ASSETS.fetch(request);
  },
};

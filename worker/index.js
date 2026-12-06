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
  const deadline = requiredText(formData, 'deadline', 200);
  const validEmail = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!name || !validEmail || !demandType || !problem || !deadline) {
    return jsonResponse({ ok: false, message: 'Dados inválidos.' }, 400);
  }

  const outbound = new FormData();
  outbound.set('Nome', name);
  outbound.set('E-mail', email);
  outbound.set('Tipo de demanda', demandType);
  outbound.set('Descrição do problema', problem);
  outbound.set('Prazo', deadline);
  outbound.set('_subject', `Novo contato pelo site BritoDev — ${demandType}`);
  outbound.set('_template', 'table');
  outbound.set('_captcha', 'false');

  const response = await fetch('https://formsubmit.co/ajax/contato@britodev.com.br', {
    method: 'POST',
    headers: { accept: 'application/json' },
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

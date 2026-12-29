import { knownPath, publicPaths } from '../src/app/shared/i18n/site-pages.ts';
import { toolActions, trackedCtas } from '../src/app/shared/analytics/events.ts';

function eventProperties(event) {
  const raw = event?.properties;
  if (typeof raw?.page !== 'string' || typeof raw?.sourcePage !== 'string') return;
  const page = knownPath(raw.page);
  const sourcePage = knownPath(raw.sourcePage);
  const language = page && publicPaths.get(page);
  if (!page || !sourcePage || raw.language !== language) return;
  const context = { page, sourcePage, language, sourceLanguage: publicPaths.get(sourcePage) };
  if (event.name === 'cta_click' && trackedCtas.has(raw.cta)) return { ...context, cta: raw.cta };
  if (event.name === 'tool_use' && toolActions.has(raw.action))
    return { ...context, action: raw.action };
  if (event.name === 'contact_form_submit' && ['success', 'error'].includes(raw.status))
    return { ...context, status: raw.status };
}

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
    const properties = eventProperties(event);
    if (!properties) {
      return jsonResponse({ ok: false }, 400);
    }

    console.log(
      JSON.stringify({
        type: 'analytics',
        name: event.name,
        properties,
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

import { serverMode } from './storage';

export type DiagnosticOperation =
  | 'workspace.load'
  | 'workspace.save'
  | 'youtube.dashboard'
  | 'youtube.publish.validation'
  | 'youtube.publish.permission'
  | 'youtube.publish.transfer'
  | 'youtube.publish.verify';

interface Entry {
  id: string;
  at: string;
  operation: DiagnosticOperation;
  category: string;
  status?: number;
}

const key = 'schizosync.diagnostics.pending';
let pending: Entry[] = [];
let sending = false;
let memoryOnly = false;

function entries(): Entry[] {
  if (memoryOnly) return pending;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string') : [];
  } catch {
    return pending;
  }
}

function store(value: Entry[]) {
  pending = value;
  try {
    localStorage.setItem(key, JSON.stringify(pending));
  } catch {
    memoryOnly = true;
  }
}

export async function flushDiagnostics() {
  if (!serverMode || sending) return;
  sending = true;
  try {
    let first: Entry | undefined;
    while ((first = entries()[0])) {
      const id = first.id;
      const response = await fetch('/api/diagnostics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SchizoSync': '1' },
        body: JSON.stringify({
          at: first.at,
          operation: first.operation,
          category: first.category,
          status: first.status,
        }),
        redirect: 'error',
        keepalive: true,
      });
      if (!response.ok && response.status !== 400) break;
      store(entries().filter((item) => item.id !== id));
    }
  } catch {
    /* Retry queued diagnostics after reconnecting or reloading. */
  } finally {
    sending = false;
  }
}

export function reportDiagnostic(operation: DiagnosticOperation, error: unknown) {
  if (!serverMode) return;
  const message = error instanceof Error ? error.message : '';
  const status = /^(?:API |permission )?([45]\d\d)\b/.exec(message)?.[1];
  let category = 'unexpected';
  if (status) category = 'http';
  else if (error instanceof Error && (error.name === 'TimeoutError' || message === 'Timeout'))
    category = 'timeout';
  else if (message === 'popup_failed') category = 'popup_blocked';
  else if (message === 'Range') category = 'invalid_range';
  else if (message === 'Upload interrupted') category = 'upload_interrupted';
  else if (message === 'Location' || message === 'videoId') category = 'invalid_upload_response';
  else if (message === 'popup_closed' || message === 'access_denied')
    category = 'authorization_cancelled';
  else if (error instanceof TypeError) category = 'network';
  store([
    ...entries().slice(-29),
    {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      operation,
      category,
      status: status ? Number(status) : undefined,
    },
  ]);
  void flushDiagnostics();
}

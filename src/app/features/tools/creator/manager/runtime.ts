export const localServer = location.origin === 'https://localhost:7282';
export let serverMode = localServer;

export async function detectServerMode() {
  if (location.protocol !== 'https:') return;
  try {
    const response = await fetch('/schizosync/runtime', {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    serverMode = response.ok && (await response.json()).integrated === true;
  } catch {
    serverMode = false;
  }
}

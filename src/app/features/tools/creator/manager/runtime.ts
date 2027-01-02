import { networks, type Network } from '../plan';

export const localServer = location.origin === 'https://localhost:7282';
export let serverMode = localServer;
export let youtubePrivateOnly = false;
export let enabledNetworks: readonly Network[] = networks;

export async function detectServerMode() {
  if (location.protocol !== 'https:') return;
  try {
    const response = await fetch('/schizosync/runtime', {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    const runtime = response.ok ? await response.json() : undefined;
    serverMode = runtime?.integrated === true;
    youtubePrivateOnly = serverMode && runtime.youtubePrivateOnly === true;
    if (serverMode && Array.isArray(runtime.networks))
      enabledNetworks = networks.filter((network) => runtime.networks.includes(network));
  } catch {
    serverMode = false;
  }
}

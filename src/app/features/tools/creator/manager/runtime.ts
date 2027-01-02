import { networks, type Network } from '../plan';

export const publicLocalMode = new URLSearchParams(location.search).get('modo') === 'local';
export const localServer = location.origin === 'https://localhost:7282';
export let serverMode = localServer && !publicLocalMode;
export let automaticYouTube = !publicLocalMode;
export let youtubePrivateOnly = false;
export let enabledNetworks: readonly Network[] = networks;

export async function detectServerMode() {
  if (publicLocalMode || location.protocol !== 'https:') return;
  try {
    const response = await fetch('/schizosync/runtime', {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    const runtime = response.ok ? await response.json() : undefined;
    serverMode = runtime?.integrated === true;
    youtubePrivateOnly = serverMode && runtime.youtubePrivateOnly === true;
    automaticYouTube = !serverMode || runtime.automaticYouTube !== false;
    const available = runtime?.assistedNetworks ?? runtime?.networks;
    if (serverMode && Array.isArray(available))
      enabledNetworks = networks.filter((network) => available.includes(network));
  } catch {
    serverMode = false;
  }
}

import { transfer, type Transfer } from './youtube-transfer';
import { measures, pacific, shift, type Day, type Sample } from './youtube-data';
export interface Auth {
  serverId?: string;
  post?: string;
  token: string;
  until: number;
}
interface Grant {
  access_token: string;
  expires_in: number;
  error?: string;
}
interface Google {
  accounts: {
    oauth2: { initTokenClient(options: Record<string, unknown>): { requestAccessToken(): void } };
  };
}
const google = () => (window as Window & { google?: Google }).google?.accounts.oauth2;
export async function loadGoogle() {
  if (google()) return;
  await new Promise<void>((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => ok();
    s.onerror = () => no(Error('Google Identity Services'));
    document.head.append(s);
  });
}
export function authorize(id: string, upload = false, captions = false) {
  const scopes = [
    'youtube.readonly',
    ...(upload
      ? ['youtube.upload', ...(captions ? ['youtube.force-ssl'] : [])]
      : ['yt-analytics.readonly']),
  ];
  return new Promise<Auth>((ok, no) => {
    const sdk = google();
    if (!sdk) return no(Error('Google Identity Services'));
    sdk
      .initTokenClient({
        client_id: id,
        scope: scopes.map((x) => 'https://www.googleapis.com/auth/' + x).join(' '),
        include_granted_scopes: false,
        prompt: 'select_account',
        error_callback: (e: { type?: string }) => no(Error(e.type || 'OAuth')),
        callback: (r: Grant) => {
          if (!r.access_token || r.error) return no(Error(r.error || 'OAuth'));
          ok({ token: r.access_token, until: Date.now() + Number(r.expires_in) * 1000 - 30000 });
        },
      })
      .requestAccessToken();
  });
}
const api = 'https://www.googleapis.com/youtube/v3/';
const upload = 'https://www.googleapis.com/upload/youtube/v3/';
export const calls = { data: 0, analytics: 0, upload: 0 };
export function publishPath(id: string, post: string) {
  return '/api/channels/' + encodeURIComponent(id) + '/publish/' + encodeURIComponent(post) + '/';
}
export async function serverGrant(
  id: string,
  post: string,
  captions: boolean,
  onPrompt: () => void,
): Promise<Auth> {
  const base = '/api/channels/' + encodeURIComponent(id) + '/publish/';
  const grant = () => ({ serverId: id, post, token: '', until: Date.now() + 45 * 60000 });
  const authorized = async () => {
    const r = await fetch(base + 'permission?captions=' + captions, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw Error('permission ' + r.status);
    return (await r.json()).authorized === true;
  };
  if (await authorized()) return grant();
  onPrompt();
  return new Promise((resolve, reject) => {
    const popup = window.open(
      '/api/channels/' + encodeURIComponent(id) + '/publish/authorize?captions=' + captions,
      '_blank',
      'popup,width=530,height=720',
    );
    if (!popup) {
      reject(Error('popup_failed'));
      return;
    }
    const start = Date.now();
    const cleanup = () => {
      clearInterval(timer);
      window.removeEventListener('message', onResult);
    };
    const onResult = (event: MessageEvent) => {
      if (event.source !== popup || event.origin !== location.origin) return;
      if (event.data === 'schizo-denied') {
        cleanup();
        reject(Error('access_denied'));
        return;
      }
      if (event.data === 'schizo-authorized') void verify(true);
    };
    let checking = false;
    async function verify(ended: boolean) {
      if (checking) return;
      checking = true;
      try {
        if (await authorized()) {
          cleanup();
          resolve(grant());
          return;
        }
        if (ended) {
          cleanup();
          reject(Error('popup_closed'));
        }
      } catch (e) {
        if (ended) {
          cleanup();
          reject(e);
        }
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(() => void verify(popup.closed || Date.now() - start > 120000), 2000);
    window.addEventListener('message', onResult);
  });
}
export async function request(auth: Auth, url: string, options: RequestInit = {}) {
  if (auth.until <= Date.now()) throw Error('401');
  calls[
    url.startsWith(upload)
      ? 'upload'
      : url.startsWith('https://youtubeanalytics.')
        ? 'analytics'
        : 'data'
  ]++;
  let res: Response;
  if (auth.serverId && auth.post && options.method === 'POST' && url.startsWith(upload)) {
    const action = url.startsWith(upload + 'videos?')
      ? 'start'
      : url.startsWith(upload + 'thumbnails/')
        ? 'cover'
        : 'caption';
    res = await fetch(publishPath(auth.serverId, auth.post) + action + new URL(url).search, {
      ...options,
      headers: { ...options.headers, 'X-SchizoSync': '1' },
      redirect: 'error',
    });
  } else if (auth.serverId) {
    const target = new URL(url);
    const resource = target.pathname.split('/').at(-1);
    if (
      options.method ||
      !resource ||
      !['channels', 'playlistItems', 'videos', 'reports'].includes(resource)
    )
      throw Error('request');
    res = await fetch(
      '/api/channels/' + encodeURIComponent(auth.serverId) + '/youtube/' + resource + target.search,
      { redirect: 'error' },
    );
    if ([401, 404, 409].includes(res.status)) {
      auth.until = 0;
      if (res.status === 401) throw Error('workspace_session');
      const error = await res.json().catch(() => null);
      throw Error(error?.code || 'reconnect');
    }
  } else
    res = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: 'Bearer ' + auth.token },
      redirect: 'error',
      credentials: 'omit',
    });
  if (!res.ok) {
    if (res.status === 401) auth.until = 0;
    const error = await res.json().catch(() => null);
    throw Error(
      [res.status, error?.error?.errors?.[0]?.reason, error?.error?.message]
        .filter(Boolean)
        .join(' · '),
    );
  }
  return res;
}
interface Item {
  id: string;
  snippet: {
    title: string;
    publishedAt: string;
    thumbnails?: { default?: { url: string } };
    customUrl?: string;
    channelId: string;
  };
  statistics: {
    viewCount?: string;
    subscriberCount?: string;
    videoCount?: string;
    likeCount?: string;
    commentCount?: string;
    hiddenSubscriberCount?: boolean;
  };
  contentDetails: { relatedPlaylists: { uploads: string }; duration: string; videoId: string };
  status: { privacyStatus: string; publishAt?: string; uploadStatus: string };
}
async function list(
  a: Auth,
  path: string,
  params: Record<string, string>,
): Promise<{ items: Item[]; nextPageToken?: string }> {
  return (await request(a, api + path + '?' + new URLSearchParams(params))).json();
}
const number = (v?: string) => (v == null ? undefined : Number(v));
function details(i: Item) {
  const s = i.statistics;
  const counts: Sample = {
    at: Date.now(),
    views: number(s.viewCount),
    subs: s.hiddenSubscriberCount ? undefined : number(s.subscriberCount),
    likes: number(s.likeCount),
    comments: number(s.commentCount),
  };
  return {
    id: i.id,
    title: i.snippet.title,
    photo: i.snippet.thumbnails?.default?.url,
    handle: i.snippet.customUrl,
    counts,
    total: number(s.videoCount),
    date: i.snippet.publishedAt,
    duration: i.contentDetails.duration,
    playlist: i.contentDetails.relatedPlaylists?.uploads,
    privacy: i.status?.privacyStatus,
  };
}
export type Entity = ReturnType<typeof details>;
export async function identity(a: Auth) {
  const data = await list(a, 'channels', {
    part: 'snippet,contentDetails,statistics',
    mine: 'true',
    maxResults: '50',
  });
  if (!data.items?.length) throw Error('noChannel');
  if (data.items.length !== 1 || data.nextPageToken) throw Error('channel');
  return details(data.items[0]);
}
export async function videos(a: Auth, c: Entity, page = '') {
  const p = await list(a, 'playlistItems', {
    part: 'contentDetails',
    playlistId: c.playlist,
    maxResults: '50',
    ...(page ? { pageToken: page } : {}),
  });
  const ids = p.items.map((i) => i.contentDetails.videoId);
  const result = ids.length
    ? (
        await list(a, 'videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: ids.join(','),
        })
      ).items
    : [];
  return {
    missing: ids.length !== result.filter((v) => v.snippet.channelId === c.id).length,
    next: p.nextPageToken,
    items: result.filter((v) => v.snippet.channelId === c.id).map(details),
  };
}
export async function aggregate(
  a: Auth,
  id: string,
  startDate: string,
  endDate: string,
  video?: string,
): Promise<Partial<Day>> {
  const metrics = [
    'views',
    'estimatedMinutesWatched',
    'subscribersGained',
    'subscribersLost',
    'likes',
    'comments',
    'shares',
  ];
  const q = new URLSearchParams({
    ids: 'channel==' + id,
    startDate,
    endDate,
    metrics: metrics.join(','),
    ...(video ? { filters: 'video==' + video } : {}),
  });
  const report = await (
    await request(a, 'https://youtubeanalytics.googleapis.com/v2/reports?' + q)
  ).json();
  const row = report.rows?.[0];
  if (
    !row ||
    !metrics.every((key, i) => report.columnHeaders?.[i]?.name === key && Number.isFinite(row[i]))
  )
    throw Error('report');
  return Object.fromEntries(metrics.map((key, i) => [key, row[i]]));
}
export async function daily(a: Auth, id: string, video?: string): Promise<Day[]> {
  const endDate = shift(pacific(), -1);
  const q = new URLSearchParams({
    ids: 'channel==' + id,
    startDate: shift(endDate, -739),
    endDate,
    dimensions: 'day',
    metrics: measures.join(','),
    sort: 'day',
    ...(video ? { filters: 'video==' + video } : {}),
  });
  const r = await (
    await request(a, 'https://youtubeanalytics.googleapis.com/v2/reports?' + q)
  ).json();
  return (r.rows ?? []).map((row: (number | string)[]) =>
    Object.fromEntries(r.columnHeaders.map((h: { name: string }, i: number) => [h.name, row[i]])),
  );
}
export async function sendVideo(
  a: Auth,
  meta: object,
  video: Blob,
  state: Transfer,
  progress: (n: number) => void,
) {
  const resume = !!state.location;
  if (!resume) {
    const mime = video.type || 'application/octet-stream';
    const init = await request(
      a,
      upload + 'videos?uploadType=resumable&part=snippet,status&notifySubscribers=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': mime,
          'X-Upload-Content-Length': String(video.size),
        },
        body: JSON.stringify(meta),
      },
    );
    const location = init.headers.get('Location');
    if (a.serverId) {
      if (!location || !a.post || !location.startsWith(publishPath(a.serverId, a.post)))
        throw Error('Location');
    } else if (!location && video.size <= 64 * 1024 * 1024) {
      state.uncertain = true;
      const boundary = crypto.randomUUID();
      const body = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        JSON.stringify(meta),
        '\r\n--' + boundary + '\r\nContent-Type: ' + mime + '\r\n\r\n',
        video,
        '\r\n--' + boundary + '--\r\n',
      ]);
      const data: Item = await (
        await request(
          a,
          upload + 'videos?uploadType=multipart&part=snippet,status&notifySubscribers=false',
          {
            method: 'POST',
            headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
            body,
          },
        )
      ).json();
      if (!data.id) throw Error('videoId');
      progress(100);
      return data;
    }
    if (!location || (!a.serverId && new URL(location).origin !== 'https://www.googleapis.com'))
      throw Error('Location');
    state.location = location;
  }
  const location = state.location!;
  const response = await transfer(
    video,
    async (headers, body) => {
      if (a.until <= Date.now()) throw Error('401');
      calls.upload++;
      const result = await fetch(location, {
        method: 'PUT',
        headers: a.serverId
          ? { ...headers, 'X-SchizoSync': '1', 'X-SchizoSync-Upload-Flow': 'partial-202' }
          : { ...headers, Authorization: 'Bearer ' + a.token },
        body,
        credentials: a.serverId ? 'same-origin' : 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      }).catch((e) => {
        if (e?.name === 'TimeoutError') throw new TypeError('Timeout');
        throw e;
      });
      if (result.status === 401) a.until = 0;
      return result;
    },
    progress,
    resume,
  );
  state.uncertain = true;
  const data: Item = await response.json();
  if (!data.id) throw Error('videoId');
  return data;
}
export async function checkVideo(a: Auth, id: string) {
  return (await list(a, 'videos', { part: 'snippet,status', id })).items[0];
}
export async function addCover(a: Auth, id: string, file: Blob) {
  await request(a, upload + 'thumbnails/set?uploadType=media&videoId=' + encodeURIComponent(id), {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type },
  });
}
export async function addCaption(a: Auth, id: string, file: Blob, language: string) {
  if (a.serverId && a.post) {
    const res = await fetch(
      publishPath(a.serverId, a.post) +
        'caption?videoId=' +
        encodeURIComponent(id) +
        '&language=' +
        encodeURIComponent(language),
      { method: 'POST', body: file, headers: { 'X-SchizoSync': '1' }, redirect: 'error' },
    );
    if (!res.ok) throw Error('SRT ' + res.status);
    return;
  }
  const boundary = crypto.randomUUID();
  const body = new Blob([
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
    JSON.stringify({ snippet: { videoId: id, language, name: language, isDraft: false } }),
    '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n',
    file,
    '\r\n--' + boundary + '--\r\n',
  ]);
  await request(a, upload + 'captions?part=snippet&uploadType=multipart', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
  });
}

export type Breakdown = 'country' | 'deviceType' | 'insightTrafficSourceType';
export interface Audience {
  label: string;
  views: number;
  minutes: number;
}
export async function breakdown(
  a: Auth,
  id: string,
  dimension: Breakdown,
  startDate: string,
  endDate: string,
  video?: string,
): Promise<Audience[]> {
  const q = new URLSearchParams({
    ids: 'channel==' + id,
    startDate,
    endDate,
    dimensions: dimension,
    metrics: 'views,estimatedMinutesWatched',
    sort: '-views',
    maxResults: '20',
    ...(video ? { filters: 'video==' + video } : {}),
  });
  const r = await (
    await request(a, 'https://youtubeanalytics.googleapis.com/v2/reports?' + q)
  ).json();
  return (r.rows ?? []).map(([label, views, minutes]: [string, number, number]) => ({
    label,
    views,
    minutes,
  }));
}

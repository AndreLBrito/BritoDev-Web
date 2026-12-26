import { breakdown, type Breakdown, type Audience } from './youtube-api';
import { Component, Input, OnDestroy, signal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { words } from './words';
import { destination, effective, record, type Workspace, type Kind, type Post } from './workspace';
import {
  differences,
  sampleHistory,
  metadata,
  shift,
  pacific,
  summarize,
  type Sample,
  type Day,
} from './youtube-data';
import {
  authorize,
  loadGoogle,
  identity,
  videos,
  daily,
  sendVideo,
  checkVideo,
  addCaption,
  addCover,
  type Entity,
  type Auth,
} from './youtube-api';
interface Account {
  info: Entity;
  auth?: Auth;
  list: Entity[];
  next?: string;
  days: Day[];
  issue: string;
}
const prefix = 'social.yt.v1.';
function historyKey(id: string, video = '') {
  return prefix + id + '/' + video;
}
function history(id: string, video = ''): Sample[] {
  try {
    return JSON.parse(localStorage.getItem(historyKey(id, video)) || '[]');
  } catch {
    return [];
  }
}
function demo(n: number): Account {
  const now = Date.now(),
    day = shift(pacific(), -2);
  const info: Entity = {
    id: 'demo' + n,
    title: n === 1 ? 'Horizonte' : 'Aurora',
    counts: { at: now, views: 84129 * n, subs: 2800 * n },
    total: 34 * n,
    playlist: '',
    photo: undefined,
    handle: undefined,
    privacy: 'public',
    date: day,
    duration: '',
  };
  const days = Array.from({ length: 65 }, (_, i) => {
    const views = Math.round((450 + 200 * Math.sin(i * n) + i * 6) * n);
    return {
      day: shift(day, i - 64),
      views,
      engagedViews: Math.round(views * 0.8),
      estimatedMinutesWatched: views * 2,
      averageViewDuration: 120,
      averageViewPercentage: 60,
      subscribersGained: 8 * n,
      subscribersLost: 2,
      comments: 3,
      likes: 15,
      dislikes: 1,
      shares: 4,
      videosAddedToPlaylists: 3,
      videosRemovedFromPlaylists: 1,
    };
  });
  return {
    info,
    days,
    list: ['01 · Horizonte', '02 · Aurora'].map((title, i) => ({
      ...info,
      title,
      id: info.id + i,
      duration: 'PT3M20S',
      counts: { at: now, views: (4321 * n) / (i + 1) + i * 0.5 * n, likes: 56, comments: 9 },
    })),
    issue: '',
  };
}
@Component({
  selector: 'app-youtube',
  host: { '[hidden]': '!visible' },
  imports: [FormsModule, DatePipe, DecimalPipe],
  templateUrl: './youtube.html',
  styleUrl: './youtube.scss',
})
export class Youtube implements OnDestroy {
  @Input({ required: true }) db!: Workspace;
  @Input({ required: true }) files!: Map<string, Partial<Record<Kind, string>>>;
  @Input() visible = false;
  @Input() activeProfile = '';
  @Input() lang = 'pt-br';
  save = output<void>();
  get t() {
    return words(this.lang);
  }
  l(pt: string, en: string, es: string) {
    return this.lang === 'en' ? en : this.lang === 'es' ? es : pt;
  }
  client =
    document.querySelector<HTMLMetaElement>('meta[name=youtube-client-id]')?.content ||
    localStorage.getItem(prefix + 'client') ||
    '';
  origin = location.origin;
  ready = signal(false);
  busy = signal(false);
  error = signal('');

  accounts: Account[] = [];
  selected?: Account;
  video?: Entity;
  videoDays: Day[] = [];
  period = 7;
  search = '';
  order = 'date';
  sort = ['date', 'views', 'likes', 'comments'] as const;
  postId = '';
  privacy = 'private';
  kids = '';
  language = 'pt-BR';
  receipt = '';
  lastId = '';
  lastChannel = '';
  lastPost = '';
  retry: Partial<Record<Kind, Blob>> = {};
  private timer = setInterval(() => {
    if (!this.busy() && this.accounts.some((a) => a.auth && a.auth.until > Date.now()))
      void this.run(async () => {
        for (const a of this.accounts)
          if (a.auth && a.auth.until > Date.now())
            try {
              await this.sync(a);
            } catch (e) {
              a.issue = String(e);
            }
      });
  }, 900000);
  constructor() {
    for (const k of Object.keys(localStorage).filter(
      (k) => k.startsWith(prefix) && k.includes('/'),
    )) {
      try {
        const rows: Sample[] = JSON.parse(localStorage.getItem(k) || '[]');
        const keep = rows.filter((r) => Date.now() - r.at <= 30 * 86400000);
        if (!keep.length) localStorage.removeItem(k);
        else if (keep.length !== rows.length) localStorage.setItem(k, JSON.stringify(keep));
      } catch {
        localStorage.removeItem(k);
      }
    }
  }
  ngOnDestroy() {
    clearInterval(this.timer);
  }
  dimension?: Breakdown;
  audience: Audience[] = [];
  inspect(d: Breakdown) {
    return this.run(async () => {
      const a = this.selected!,
        s = this.stats!;
      this.dimension = undefined;
      this.audience = a.auth
        ? await breakdown(a.auth, a.info.id, d, s.start, s.end, this.video?.id)
        : {
            country: ['BR', 'PT'],
            deviceType: ['MOBILE', 'DESKTOP'],
            insightTrafficSourceType: ['YT_SEARCH', 'RELATED_VIDEO'],
          }[d].map((label, i) => ({
            label,
            views: Math.floor(s.views * (i ? 0.3 : 0.7)),
            minutes: Math.floor(s.hours * 60 * (i ? 0.3 : 0.7)),
          }));
      this.dimension = d;
    });
  }
  expired(a: Account) {
    return !!a.auth && a.auth.until <= Date.now();
  }
  get sample() {
    return !!this.selected && !this.selected.auth;
  }
  get current() {
    return this.video ?? this.selected?.info;
  }
  get days() {
    return this.video ? this.videoDays : (this.selected?.days ?? []);
  }
  get stats() {
    return summarize(this.days, this.period, this.selected?.days.at(-1)?.day);
  }
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  summary(a: Account) {
    const end = this.accounts
      .map((c) => c.days.at(-1)?.day)
      .filter((d): d is string => !!d)
      .sort()[0];
    return summarize(a.days, this.period, end);
  }
  get previous() {
    const s = this.stats;
    return s ? summarize(this.days, this.period, shift(s.start, -1)) : undefined;
  }
  get deltas() {
    const c = this.current!;
    return differences(
      this.sample
        ? [12, 24, 48, 168, 720].map((h) => ({
            at: c.counts.at - h * 3600000,
            views: Math.max(0, (c.counts.views ?? 0) - h * 5),
            subs: c.counts.subs && c.counts.subs - Math.round(h / 4),
          }))
        : history(this.selected!.info.id, this.video?.id),
      c.counts,
    );
  }
  get sorted() {
    return (
      this.selected?.list
        .filter((v) => v.title.toLowerCase().includes(this.search.toLowerCase()))
        .sort((a, b) =>
          this.order === 'date'
            ? b.date.localeCompare(a.date)
            : (b.counts[this.order as 'views'] ?? -1) - (a.counts[this.order as 'views'] ?? -1),
        ) ?? []
    );
  }
  async run(fn: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await fn();
    } catch (e) {
      this.error.set(String(e));
    } finally {
      this.busy.set(false);
    }
  }
  setup() {
    return this.run(async () => {
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(this.client.trim()))
        throw Error('Client ID');
      this.client = this.client.trim();
      await loadGoogle();
      localStorage.setItem(prefix + 'client', this.client);
      this.ready.set(true);
    });
  }
  choose(a: Account) {
    this.dimension = undefined;
    this.selected = a;
    this.video = undefined;
    this.videoDays = [];
    this.postId = '';
    this.search = '';
    this.error.set('');
  }
  examples() {
    this.accounts = [demo(1), demo(2)];
    this.choose(this.accounts[0]);
  }
  connect() {
    return this.run(async () => {
      const auth = await authorize(this.client);
      const info = await identity(auth);
      if (this.sample) this.accounts = [];
      const a: Account = { auth, info, days: [], list: [], issue: '' };
      this.accounts = [...this.accounts.filter((x) => x.info.id !== info.id), a];
      this.choose(a);
      await this.sync(a, true);
    });
  }
  disconnect(a: Account) {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(historyKey(a.info.id))) localStorage.removeItem(key);
    this.accounts = this.accounts.filter((x) => x !== a);
    if (this.lastChannel === a.info.id) {
      this.lastId = this.receipt = '';
      this.retry = {};
    }
    if (this.accounts.length) this.choose(this.accounts[0]);
    else {
      this.selected = undefined;
      this.video = undefined;
      this.postId = '';
    }
  }
  remember(a: Account, v?: Entity) {
    const key = historyKey(a.info.id, v?.id);
    try {
      localStorage.setItem(
        key,
        JSON.stringify(sampleHistory(history(a.info.id, v?.id), (v ?? a.info).counts)),
      );
    } catch {
      a.issue = this.l('Armazenamento cheio', 'Storage full', 'Almacenamiento lleno');
    }
  }
  async sync(a: Account, first = false) {
    const auth = a.auth!;
    if (!first) {
      const info = await identity(auth);
      if (info.id !== a.info.id) throw Error('channel');
      a.info = info;
    }
    if (a === this.selected) this.dimension = undefined;
    a.issue = '';
    this.remember(a);
    try {
      await this.page(a, false);
    } catch (e) {
      a.issue = String(e);
    }
    try {
      a.days = await daily(auth, a.info.id);
    } catch (e) {
      a.days = [];
      a.issue += ' Analytics: ' + String(e);
    }
    if (this.selected === a && this.video) {
      const updated = a.list.find((v) => v.id === this.video?.id);
      if (updated) await this.detail(updated);
      else this.video = undefined;
    }
  }
  refresh() {
    return this.run(() => this.sync(this.selected!));
  }
  more() {
    return this.run(() => this.page(this.selected!, true));
  }
  async page(a: Account, more: boolean) {
    const result = await videos(a.auth!, a.info, more ? a.next : '');
    a.next = result.next;
    a.list = more ? [...a.list, ...result.items] : result.items;
    for (const v of result.items) this.remember(a, v);
  }
  open(v: Entity) {
    document.getElementById('yt-metrics')?.scrollIntoView({ block: 'start' });
    return this.run(() => this.detail(v));
  }
  async detail(v: Entity) {
    this.dimension = undefined;
    this.video = v;
    this.videoDays = [];
    const a = this.selected!;
    this.videoDays = a.auth
      ? await daily(a.auth, a.info.id, v.id)
      : a.days.map((d) => ({ ...d, views: Math.floor(d.views / 10) }));
  }
  get profile() {
    return this.db.profiles.find((p) => p.id === this.activeProfile && !p.archived);
  }
  get posts() {
    return this.db.posts.filter(
      (p) =>
        p.profile === this.profile?.id &&
        p.plan.redes.YouTube &&
        destination(p, this.profile, 'YouTube'),
    );
  }
  get post() {
    return this.posts.find((p) => p.id === this.postId);
  }
  fields(p: Post) {
    return effective(p, this.profile, 'YouTube');
  }
  target(p: Post) {
    return destination(p, this.profile, 'YouTube')!;
  }
  pick(id: string) {
    this.postId = id;
    this.kids = '';
    const c = this.post && this.target(this.post);
    this.language = c?.language || this.profile?.language || 'pt-BR';
    this.privacy = 'private';
  }
  description(p: Post) {
    const f = this.fields(p);
    return [f.descricao, f.hashtags].filter(Boolean).join('\n\n');
  }
  matches(p: Post) {
    const name = this.target(p).name.trim(),
      info = this.selected!.info;
    return (
      name === info.id ||
      name.replace(/^@/, '').toLowerCase() === info.handle?.replace(/^@/, '').toLowerCase()
    );
  }
  publish() {
    return this.run(async () => {
      if (this.retry.cover || this.retry.srt)
        throw Error(
          this.l(
            'Conclua os anexos pendentes antes do próximo envio.',
            'Finish pending attachments before uploading.',
            'Completa los adjuntos pendientes antes de subir.',
          ),
        );
      const p = this.post!,
        a = this.selected!,
        urls = { ...this.files.get(p.id) },
        f = this.fields(p),
        lang = this.language;
      if (
        !a.auth ||
        !this.matches(p) ||
        !urls.video ||
        this.lastPost === p.id ||
        ['sent', 'scheduled', 'published'].includes(p.states.YouTube || '')
      )
        throw Error(
          this.l(
            'Confira o destino, o estado e o vídeo no editor.',
            'Check destination, status and video in editor.',
            'Revisa el destino, el estado y el vídeo.',
          ),
        );
      if ((p.files.cover && !urls.cover) || (p.files.srt && !urls.srt))
        throw Error(
          this.l(
            'Reanexe os arquivos no editor.',
            'Reattach files in editor.',
            'Adjunta los archivos en el editor.',
          ),
        );
      if (urls.srt && !/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(lang)) throw Error(this.t.language);
      const meta = metadata(f.titulo, this.description(p), this.privacy, this.kids, f.data);
      if (
        !confirm(
          [
            a.info.title,
            a.info.handle,
            a.info.id,
            meta.snippet.title,
            p.files.video,
            p.files.cover,
            p.files.srt,
            meta.status.privacyStatus,
            meta.status.publishAt,
            this.l('Enviar ao YouTube?', 'Upload to YouTube?', '¿Enviar a YouTube?'),
          ]
            .filter(Boolean)
            .join('\n'),
        )
      )
        return;
      const auth = await authorize(this.client, true, !!urls.srt);
      const get = async (url: string) => {
        if (!url.startsWith('blob:')) throw Error('URL');
        return (await fetch(url)).blob();
      };
      const video = await get(urls.video),
        cover = urls.cover ? await get(urls.cover) : undefined,
        srt = urls.srt ? await get(urls.srt) : undefined;
      if (!video.size || !video.type.startsWith('video/')) throw Error(this.t.video);
      if (cover && (cover.size > 2097152 || !['image/png', 'image/jpeg'].includes(cover.type)))
        throw Error('PNG/JPG · 2 MB');
      if (srt && srt.size > 104857600) throw Error('SRT · 100 MB');
      if (
        (await identity(auth)).id !== a.info.id ||
        this.post !== p ||
        !this.matches(p) ||
        JSON.stringify(meta) !==
          JSON.stringify(
            metadata(
              this.fields(p).titulo,
              this.description(p),
              this.privacy,
              this.kids,
              this.fields(p).data,
            ),
          )
      )
        throw Error('channel / draft');
      this.lastChannel = a.info.id;
      this.lastId = '';
      this.receipt = this.l(
        'Enviando. Se houver interrupção, confira o Studio antes de repetir.',
        'Uploading. Check Studio before retrying.',
        'Enviando. Revisa Studio antes de repetir.',
      );
      const result = await sendVideo(auth, meta, video);
      if (result.snippet.channelId !== a.info.id) throw Error('channel');
      this.lastId = result.id;
      this.lastPost = p.id;
      this.lastChannel = a.info.id;
      this.retry = { cover, srt };
      this.captionLanguage = lang;
      this.receipt = result.id + ' · ' + result.status.privacyStatus;
      const scheduled = result.status.publishAt;
      record(
        this.db,
        p,
        'YouTube',
        scheduled ? 'scheduled' : 'sent',
        this.receipt + (scheduled ? ' · ' + scheduled : ''),
      );
      this.save.emit();
      await this.verify(auth);
    });
  }
  captionLanguage = '';
  check() {
    return this.run(async () => {
      const a = this.selected!;
      if (!a.auth || a.info.id !== this.lastChannel) return;
      const auth =
        this.retry.srt || this.retry.cover
          ? await authorize(this.client, true, !!this.retry.srt)
          : a.auth;
      if ((await identity(auth)).id !== this.lastChannel) throw Error('channel');
      await this.verify(auth);
    });
  }
  async verify(auth: Auth) {
    const v = await checkVideo(auth, this.lastId);
    if (!v || v.id !== this.lastId || v.snippet.channelId !== this.lastChannel)
      throw Error('videoId');
    this.receipt = [v.id, v.status.privacyStatus, v.status.uploadStatus, v.status.publishAt]
      .filter(Boolean)
      .join(' · ');
    const p = this.db.posts.find((post) => post.id === this.lastPost);
    if (
      p &&
      v.status.uploadStatus === 'processed' &&
      v.status.privacyStatus === 'public' &&
      p.states.YouTube === 'sent' &&
      record(this.db, p, 'YouTube', 'published', this.receipt)
    )
      this.save.emit();
    if (v.status.uploadStatus !== 'processed') return;
    if (this.retry.cover) {
      await addCover(auth, v.id, this.retry.cover);
      delete this.retry.cover;
    }
    if (this.retry.srt) {
      await addCaption(auth, v.id, this.retry.srt, this.captionLanguage);
      delete this.retry.srt;
    }
  }
}

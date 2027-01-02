import type { Transfer } from './youtube-transfer';
import { readSessions } from './youtube-session';
import { serverMode, youtubePrivateOnly } from './runtime';
import { reportDiagnostic, type DiagnosticOperation } from './diagnostics';
import { isLocalMediaUrl } from './local-media';
import {
  entry,
  readDirectory,
  upsert,
  sameChannel,
  matchesChannel,
  type SavedChannel,
} from './youtube-directory';
import { OnChanges, LOCALE_ID, inject, type TemplateRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import '@angular/common/locales/global/pt';
import '@angular/common/locales/global/es';
import { Trend, graph, type Metric } from './trend';
import { breakdown, type Breakdown, type Audience } from './youtube-api';
import { Component, Input, OnDestroy, signal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { words } from './words';
import { readQueueJobs, type QueueJob } from './publication-attention';
import {
  destination,
  effective,
  record,
  type Workspace,
  type Kind,
  type Post,
  type Stage,
} from './workspace';
import {
  totalLikes,
  intervalDays,
  csv,
  differences,
  sampleHistory,
  metadata,
  scheduleInstant,
  shift,
  pacific,
  summarize,
  type Sample,
  type Day,
} from './youtube-data';
import {
  publishPath,
  serverGrant,
  authorize,
  loadGoogle,
  identity,
  videos,
  aggregate,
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
  incomplete?: boolean;
  reports?: Map<string, Partial<Day> | 'loading' | 'failed'>;
  days: Day[];
  samples?: Sample[];
  issue: string;
}
interface UploadAttempt {
  post: string;
  channel: string;
  channelTitle: string;
  title?: string;
  created: string;
  videoId?: string;
}
type UploadStatus =
  | {
      state: 'confirmed';
      video: { id: string; title: string; privacy: string; processing: string; publishAt?: string };
    }
  | { state: 'incomplete'; received?: number; total: number }
  | { state: 'needs_video_id' | 'expired' | 'permission_required' };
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
  const days = Array.from({ length: 740 }, (_, i) => {
    const views = Math.round((450 + 200 * Math.sin(i * n) + i * 6) * n);
    return {
      day: shift(day, i - 739),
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

  providers: [
    {
      provide: LOCALE_ID,
      useFactory: () => inject(ActivatedRoute).snapshot.data['language'] || 'pt-BR',
    },
  ],
  host: { '[hidden]': '!visible' },
  imports: [Trend, FormsModule, DatePipe, DecimalPipe, NgTemplateOutlet],
  templateUrl: './youtube.html',
  styleUrl: './youtube.scss',
})
export class Youtube implements OnDestroy, OnChanges {
  @Input({ required: true }) db!: Workspace;
  @Input({ required: true }) files!: Map<string, Partial<Record<Kind, string>>>;
  @Input() visible = false;
  @Input() queueFocus = '';
  clearQueueFocus = output<void>();
  @Input() activeProfile = '';
  @Input() lang = 'pt-br';
  save = output<void>();
  draftChanged = output<void>();
  uploadActive = output<boolean>();
  attachmentsPending = output<string>();
  @Input() draftContext?: { post: Post; updated: string; channel?: string };
  get draft() {
    return this.draftContext?.post;
  }
  @Input() editor = false;
  @Input() editorSave?: TemplateRef<unknown>;
  editorMedia = output<void>();
  configure = output<void>();
  tab: 'home' | 'content' | 'audience' | 'compare' | 'settings' = 'home';
  metric: Metric = 'views';
  filter = '';
  get tabs() {
    return {
      home: this.l('Visão geral', 'Overview', 'Resumen'),
      content: this.l('Conteúdo', 'Content', 'Contenido'),
      audience: this.l('Público', 'Audience', 'Audiencia'),
      compare: this.l('Comparar canais', 'Compare channels', 'Comparar canales'),
      settings: this.l('Configurações', 'Settings', 'Configuración'),
    };
  }
  readonly keys = ['home', 'content', 'audience', 'compare', 'settings'] as const;
  readonly metrics = ['views', 'hours', 'net', 'likes', 'interactions'] as const;
  get labels() {
    return {
      views: this.l('Visualizações', 'Views', 'Visualizaciones'),
      hours: this.l('Horas assistidas', 'Watch hours', 'Horas vistas'),
      net: this.l('Saldo de inscritos', 'Net subscribers', 'Saldo de suscriptores'),
      likes: this.l('Saldo de likes', 'Net likes', 'Saldo de likes'),
      interactions: this.l('Interações', 'Interactions', 'Interacciones'),
    };
  }
  private lastWorkspace?: Workspace;
  private recoveryVisible = false;
  ngOnChanges() {
    if (this.backend && this.db && this.lastWorkspace !== this.db) {
      this.lastWorkspace = this.db;
      this.savedChannels = this.savedChannels.map((row) => {
        const link = this.db.bindings?.find((b) => b.id === row.id);
        return { ...row, alias: link?.alias ?? '', localId: link?.localId ?? '' };
      });
    }
    const recoveryVisible = this.backend && this.visible && !this.editor;
    if (recoveryVisible && this.queueFocus) this.tab = 'home';
    if (recoveryVisible && !this.recoveryVisible && this.signedIn)
      void this.loadAttempts().catch((e) => reportDiagnostic('youtube.publish.verify', e));
    this.recoveryVisible = recoveryVisible;
    if (this.visible && this.editor && this.draft) {
      const p = this.draft;
      const c = destination(p, this.profile, 'YouTube');
      const date = this.fields(p).data || '';
      if (this.draftDate !== date) {
        this.draftDate = date;
        this.privacy = date && !this.privateOnly ? 'schedule' : this.defaultPrivacy(c?.visibility);
        this.error.set('');
      }
      if (this.postId !== p.id || this.channelId !== c?.id) {
        this.channelId = c?.id;
        this.pick(p.id);
        if (c) {
          const a = this.accounts.find((a) => this.matches(p, a));
          if (a && a !== this.selected) this.choose(a);
        }
      }
    }
  }
  channelId?: string;
  go(tab: typeof this.tab) {
    this.newConnection = false;
    this.tab = tab;
    this.error.set('');
    if (tab === 'content' || tab === 'compare' || tab === 'home') {
      this.video = undefined;
      this.dimension = undefined;
    }
    this.loadTotals();
  }

  readonly latest = shift(pacific(), -1);
  readonly earliest = shift(this.latest, -739);
  from = shift(this.latest, -29);
  to = this.latest;
  customEnd?: string;
  get span() {
    return intervalDays(this.from, this.to, this.earliest, this.latest);
  }
  change(n: number, end?: string) {
    if (!n) return;
    this.customEnd = end;
    this.period = n;
    this.loadTotals();
    this.dimension = undefined;
  }
  get chart() {
    const compare = this.tab === 'compare';
    const s = compare ? this.summary(this.selected!) : this.stats;
    if (!s) return;
    const series = compare
      ? this.accounts.map((a) => ({ title: a.info.title, items: a.days }))
      : [{ title: this.labels[this.metric], items: s.items }];
    return graph(series, s.start, this.period, this.metric);
  }
  trend(k: Metric) {
    const prev = this.previous,
      current = this.stats;
    if (
      !prev ||
      !current ||
      prev.items.length !== this.period ||
      current.items.length !== this.period ||
      prev.estimated ||
      current.estimated ||
      prev[k] <= 0
    )
      return;
    return ((current[k] - prev[k]) / prev[k]) * 100;
  }
  async begin() {
    if (!this.client) {
      this.tab = 'settings';
      return;
    }
    if (!this.ready()) {
      await this.setup();
      if (!this.ready()) {
        this.tab = 'settings';
        return;
      }
    }
    await this.connect();
  }
  get t() {
    return words(this.lang);
  }
  l(pt: string, en: string, es: string) {
    return this.lang === 'en' ? en : this.lang === 'es' ? es : pt;
  }
  readonly appClient = document.querySelector<HTMLMetaElement>('meta[name=youtube-client-id]')
    ?.content;
  client = this.appClient || localStorage.getItem(prefix + 'client') || '';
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
  order = 'views';
  ascending = false;
  visibilityName(value: string) {
    return value === 'private'
      ? this.t.private
      : value === 'public'
        ? this.t.everyone
        : value === 'unlisted'
          ? this.t.unlisted
          : '—';
  }
  get directionLabel() {
    if (this.order === 'date')
      return this.ascending
        ? this.l('Mais antigos', 'Oldest', 'Más antiguos')
        : this.l('Mais recentes', 'Newest', 'Más recientes');
    return this.ascending
      ? this.l('Menor primeiro', 'Lowest first', 'Menor primero')
      : this.l('Maior primeiro', 'Highest first', 'Mayor primero');
  }
  sort = ['date', 'views', 'likes', 'comments'] as const;
  postId = '';
  privacy = 'private';
  private draftDate = '';
  language = 'pt-BR';
  receipt = '';
  lastId = '';
  lastChannel = '';
  lastPost = '';
  retry: Partial<Record<Kind, Blob>> = {};
  private clock = signal(Date.now());
  private heartbeat = setInterval(() => {
    this.clock.set(Date.now());
    this.pruneSessions();
  }, 30000);
  private timer = setInterval(() => {
    if (
      !this.pending &&
      !this.guide &&
      !this.editing &&
      !this.busy() &&
      this.accounts.some((a) => a.auth && a.auth.until > Date.now())
    )
      void this.run(async () => {
        for (const a of this.accounts)
          if (a.auth && a.auth.until > Date.now())
            try {
              await this.sync(a);
            } catch (e) {
              a.issue = this.reason(e);
            }
      });
  }, 900000);
  constructor() {
    if (!this.backend) this.storeChannels(this.savedChannels);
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
    if (this.backend) void this.restoreServer();
    else this.restoreSessions();
  }
  private get sessions() {
    return readSessions(this.client);
  }
  private pruneSessions() {
    for (const a of this.accounts)
      if (a.auth?.token && a.auth.until <= Date.now()) {
        if (a.auth.until === 0) this.sessions.remove(a.info.id);
        else this.sessions.expire(a.info.id);
        a.auth.token = '';
      }
  }
  readonly backend = serverMode;
  readonly privateOnly = youtubePrivateOnly;
  readonly localDev = ['http://127.0.0.1:4282', 'http://localhost:4282'].includes(location.origin);
  signedIn = false;
  @Input() prepareQueue?: (channel: string, target: string) => Promise<void>;
  readonly jobs = signal<QueueJob[]>([]);
  get visibleJobs() {
    return this.queueFocus ? this.jobs().filter((job) => job.id === this.queueFocus) : this.jobs();
  }
  private readonly queueTimer = setInterval(() => {
    if (this.backend && this.visible && this.signedIn && !document.hidden)
      void this.loadJobs().catch(() => undefined);
  }, 5000);
  async loadJobs() {
    this.jobs.set(await readQueueJobs());
  }
  queueStatus(state: string) {
    const names: Record<string, [string, string, string]> = {
      scheduled: ['Agendado no YouTube', 'Scheduled on YouTube', 'Programado en YouTube'],
      published: ['Publicado no YouTube', 'Published on YouTube', 'Publicado en YouTube'],
      queued: ['Na fila', 'Queued', 'En cola'],
      quota_wait: [
        'Em espera por cota diária',
        'Waiting for daily quota',
        'En espera por la cuota diaria',
      ],
      working: ['Enviando ao YouTube', 'Sending to YouTube', 'Enviando a YouTube'],
      sent: ['Recebido pelo YouTube', 'Received by YouTube', 'Recibido por YouTube'],
      permission_required: [
        'Autorização necessária',
        'Authorization required',
        'Autorización necesaria',
      ],
      late: [
        'Horário expirado. Reagende o envio.',
        'Schedule elapsed. Reschedule the upload.',
        'Horario vencido. Reprograma el envío.',
      ],
      approval_required: [
        'Aguardando liberação de envio público',
        'Waiting for public upload approval',
        'Esperando aprobación para publicar',
      ],
      cancelled: ['Envio cancelado', 'Upload cancelled', 'Envío cancelado'],
      cancelled_private: [
        'Agendamento cancelado · Vídeo privado',
        'Schedule cancelled · Private video',
        'Programación cancelada · Vídeo privado',
      ],
      failed: ['Envio incompleto', 'Upload incomplete', 'Envío incompleto'],
      unconfirmed: [
        'Confira o vídeo no Studio',
        'Check the video in Studio',
        'Comprueba el vídeo en Studio',
      ],
      expired: [
        'Arquivos temporários expiraram',
        'Temporary files expired',
        'Archivos temporales vencidos',
      ],
      destination_unavailable: [
        'Destino indisponível',
        'Destination unavailable',
        'Destino no disponible',
      ],
    };
    return this.l(...(names[state] || [state, state, state]));
  }
  queueJob(post: Post) {
    return this.jobs().find(
      (job) => job.post === post.id && job.channel === this.selected?.info.id,
    );
  }
  queueAction(
    job: ReturnType<Youtube['jobs']>[number],
    action: 'resume' | 'cancel' | 'schedule',
    value = '',
  ) {
    return this.run(
      async () => {
        if (
          action === 'cancel' &&
          !confirm(
            this.l(
              'Cancelar este agendamento?',
              'Cancel this schedule?',
              '¿Cancelar esta programación?',
            ),
          )
        )
          return;
        if (
          (action === 'resume' && job.state === 'permission_required') ||
          (action !== 'resume' && !!job.videoId)
        )
          await this.permission(job.channel, job.post, job.scheduled || job.captions);
        const at = action === 'schedule' ? scheduleInstant(value, job.timezone || this.zone) : NaN;
        if (action === 'schedule' && !Number.isFinite(at)) throw Error(this.dateHint);
        const response = await fetch(
          '/api/youtube/jobs/' + job.id + (action === 'resume' ? '/resume' : '/schedule'),
          {
            method: action === 'resume' ? 'POST' : 'PUT',
            redirect: 'error',
            headers: { 'Content-Type': 'application/json', 'X-SchizoSync': '1' },
            ...(action === 'resume'
              ? {}
              : {
                  body: JSON.stringify({
                    publishAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
                    date: value,
                  }),
                }),
          },
        );
        if (response.status === 429)
          throw Error(
            this.l(
              'Cota diária atingida. Confira a programação no Studio antes de tentar novamente.',
              'Daily quota reached. Check the schedule in Studio before retrying.',
              'Se alcanzó la cuota diaria. Comprueba la programación en Studio antes de reintentar.',
            ),
          );
        if (!response.ok)
          throw Error(
            this.l(
              'O envio mudou de estado. Atualize e confira no Studio.',
              'The upload changed state. Refresh and check Studio.',
              'El envío cambió de estado. Actualiza y comprueba en Studio.',
            ),
          );
        await this.loadJobs();
      },
      () => 'youtube.publish.verify',
    );
  }
  readonly attempts = signal<UploadAttempt[]>([]);
  readonly attemptStatus = signal<Record<string, UploadStatus>>({});
  readonly studioLinks: Record<string, string> = {};
  private async loadAttempts() {
    const response = await fetch('/api/youtube/upload-attempts', { redirect: 'error' });
    if (!response.ok) throw Error('API ' + response.status);
    this.attempts.set(await response.json());
    await this.loadJobs();
  }
  attemptTitle(attempt: UploadAttempt) {
    return (
      attempt.title ||
      this.db.events.find((event) => event.post === attempt.post && event.network === 'YouTube')
        ?.title ||
      this.l(
        'Envio sem título registrado',
        'Upload without a recorded title',
        'Envío sin título registrado',
      )
    );
  }
  checkAttempt(attempt: UploadAttempt, link?: string) {
    return this.run(
      async () => {
        const videoId = link ? this.studioVideoId(link.trim()) : undefined;
        if (link && !videoId)
          throw Error(
            this.l(
              'Cole o link do vídeo no Studio ou seu ID.',
              'Paste the Studio video link or its ID.',
              'Pega el enlace de Studio o el ID del vídeo.',
            ),
          );
        const response = await fetch(publishPath(attempt.channel, attempt.post) + 'status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-SchizoSync': '1' },
          body: JSON.stringify({ videoId }),
          redirect: 'error',
        });
        if (response.status === 404 && videoId)
          throw Error(
            this.l(
              'O vídeo não foi encontrado nesse canal.',
              'The video was not found on this channel.',
              'El vídeo no se encontró en este canal.',
            ),
          );
        if (response.status === 409)
          throw Error(
            this.l(
              'Esse vídeo já está vinculado a outro envio, ou o registro mudou. Atualize a lista.',
              'This video is already linked to an upload, or the record changed. Refresh the list.',
              'El vídeo ya está vinculado a otro envío o el registro cambió. Actualiza la lista.',
            ),
          );
        if (!response.ok) throw Error('API ' + response.status);
        const status: UploadStatus = await response.json();
        this.attemptStatus.update((rows) => ({ ...rows, [attempt.post]: status }));
        if (status.state === 'confirmed') {
          this.reconcileHistory(attempt, status.video);
          delete this.studioLinks[attempt.post];
          await this.loadAttempts();
        }
      },
      () => 'youtube.publish.verify',
    );
  }
  private studioVideoId(value: string) {
    const valid = /^[A-Za-z0-9_-]{11}$/;
    if (valid.test(value)) return value;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return;
      const id =
        url.hostname === 'studio.youtube.com'
          ? /^\/video\/([\w-]{11})(?:\/|$)/.exec(url.pathname)?.[1]
          : ['www.youtube.com', 'youtube.com'].includes(url.hostname)
            ? url.searchParams.get('v') || /^\/shorts\/([\w-]{11})(?:\/|$)/.exec(url.pathname)?.[1]
            : url.hostname === 'youtu.be'
              ? url.pathname.slice(1)
              : undefined;
      return id && valid.test(id) ? id : undefined;
    } catch {
      return;
    }
  }
  private reconcileHistory(
    attempt: UploadAttempt,
    video: Extract<UploadStatus, { state: 'confirmed' }>['video'],
  ) {
    const post =
      this.db.posts.find((item) => item.id === attempt.post) ??
      (this.draft?.id === attempt.post ? this.draft : undefined);
    const profile = this.db.profiles.find((item) => item.id === post?.profile);
    const prior = this.db.events.find(
      (event) => event.post === attempt.post && event.network === 'YouTube',
    );
    const failed = ['failed', 'rejected', 'deleted'].includes(video.processing);
    const stage: Stage = failed
      ? 'failed'
      : video.publishAt
        ? 'scheduled'
        : video.privacy === 'public' && video.processing === 'processed'
          ? 'published'
          : 'sent';
    localStorage.setItem(this.uploadKey(attempt.channel, attempt.post), video.id);
    if (prior?.stage === stage && prior.note.startsWith(video.id)) return;
    const note = [video.id, video.privacy, video.processing].filter(Boolean).join(' · ');
    if (post) post.states.YouTube = stage;
    this.db.events.unshift({
      post: attempt.post,
      profile: profile?.id ?? prior?.profile ?? '',
      title: video.title || this.attemptTitle(attempt),
      network: 'YouTube',
      target: attempt.channelTitle,
      stage,
      at: new Date().toISOString(),
      note,
    });
    this.save.emit();
  }
  serverIds = new Set<string>();
  private restoreServer() {
    return this.run(async () => {
      const response = await fetch('/api/channels', { redirect: 'error' });
      if (response.status === 401) return;
      if (!response.ok) throw Error('API ' + response.status);
      this.signedIn = true;
      void this.loadAttempts().catch((e) => reportDiagnostic('youtube.publish.verify', e));
      const rows: { id: string; title: string }[] = await response.json();
      this.serverIds = new Set(rows.map((row) => row.id));
      const errors: string[] = [];
      for (const row of rows) {
        const auth: Auth = { serverId: row.id, token: '', until: Number.MAX_SAFE_INTEGER };
        const saved = this.db.bindings?.find((b) => b.id === row.id) ?? this.saved(row.id);
        try {
          const info = await identity(auth);
          if (info.id !== row.id) throw Error('channel');
          this.storeChannels(
            upsert(this.savedChannels, entry(info, saved?.alias ?? '', saved?.localId ?? '')),
          );
          const account: Account = { auth, info, days: [], list: [], issue: '' };
          this.accounts.push(account);
          await this.sync(account, true);
        } catch (e) {
          reportDiagnostic('youtube.dashboard', e);
          if (!this.saved(row.id))
            this.storeChannels(
              upsert(this.savedChannels, {
                ...row,
                alias: '',
                photo: '',
                handle: '',
                localId: '',
                updated: Date.now(),
              }),
            );
          errors.push(row.title + ' · ' + this.reason(e));
        }
      }
      const draft = this.editor && this.draft;
      const target = draft && this.accounts.find((a) => this.matches(draft, a));
      const selected =
        target ||
        this.accounts.find((a) => a.info.id === this.sessions.active()) ||
        this.accounts[0];
      if (selected) this.choose(selected);
      this.error.set(errors.join(' · '));
    });
  }
  logout() {
    return this.run(async () => {
      const response = await fetch('/api/logout', {
        method: 'POST',
        headers: { 'X-SchizoSync': '1' },
      });
      if (!response.ok) throw Error('API ' + response.status);
      location.reload();
    });
  }
  unlink(row: SavedChannel) {
    if (
      !confirm(
        this.l(
          'Desconectar da API e apagar o vínculo local de ',
          'Disconnect from API and remove local link for ',
          'Desconectar de la API y eliminar el vínculo de ',
        ) +
          row.title +
          '?',
      )
    )
      return;
    return this.run(async () => {
      const response = await fetch('/api/channels/' + encodeURIComponent(row.id), {
        method: 'DELETE',
        headers: { 'X-SchizoSync': '1' },
      });
      if (!response.ok && response.status !== 404) throw Error('API ' + response.status);
      this.serverIds.delete(row.id);
      this.forget(row, true);
    });
  }
  get visibleChannels() {
    return this.backend
      ? this.savedChannels.filter((row) => this.serverIds.has(row.id))
      : this.savedChannels;
  }
  private restoreSessions() {
    const sessions = this.sessions;
    const saved = this.savedChannels.flatMap(({ id }) => {
      const auth = sessions.read(id);
      return auth || sessions.snapshot(id) ? [{ id, auth }] : [];
    });
    if (!saved.length) return;
    void this.run(async () => {
      const sdk = loadGoogle()
        .then(() => this.ready.set(true))
        .catch(() => this.ready.set(false));
      const failures: string[] = [];
      for (const { id, auth } of saved) {
        const cached = sessions.snapshot(id);
        if (!auth) {
          if (cached)
            this.accounts.push({
              ...cached,
              incomplete: true,
              auth: { token: '', until: 1 },
              issue: '',
            });
          continue;
        }
        try {
          const info = await identity(auth);
          if (info.id !== id) {
            sessions.remove(id);
            throw Error('channel');
          }
          const a: Account = { auth, info, days: [], list: [], issue: '' };
          await this.sync(a, true);
          if (auth.until <= Date.now()) throw Error('401');
          this.accounts.push(a);
        } catch (e) {
          if (auth.until === 0) sessions.remove(id);
          else if (cached && sessions.snapshot(id))
            this.accounts.push({ ...cached, incomplete: true, auth, issue: this.reason(e) });
          failures.push(this.saved(id)?.title + ' · ' + this.reason(e));
        }
      }
      const draft = this.editor && this.draft;
      const target = draft && this.accounts.find((a) => this.matches(draft, a));
      const selected =
        target || this.accounts.find((a) => a.info.id === sessions.active()) || this.accounts[0];
      if (selected) this.choose(selected);
      this.error.set(failures.join(' · '));
      await sdk;
    });
  }
  ngOnDestroy() {
    clearInterval(this.queueTimer);
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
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
    return !!a.auth && a.auth.until <= Math.max(this.clock(), Date.now());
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
  private readonly revision = signal(0);
  get accumulated() {
    const a = this.selected!;
    return this.video ? this.video.counts.likes : totalLikes(a.list, !!a.next || !!a.incomplete);
  }
  private report(a: Account, rows: Day[], end?: string, video?: string) {
    this.revision();
    if (!end) return;
    const key = [video ?? '', this.period, end].join(':');
    const value = a.reports?.get(key);
    const result = summarize(rows, this.period, end, typeof value === 'object' ? value : undefined);
    if (!result) return;
    return {
      ...result,
      estimated: !!a.auth && typeof value !== 'object',
      loading: value === 'loading',
    };
  }
  private loadTotals() {
    const compare = this.tab === 'compare';
    if (!this.selected || (!compare && this.tab !== 'home')) return;
    for (const a of compare ? this.accounts : [this.selected]) {
      const auth = a.auth;
      if (!auth || this.expired(a)) continue;
      const video = compare ? undefined : this.video?.id;
      const current = compare ? this.summary(a) : this.stats;
      const reports = (a.reports ??= new Map());
      for (const range of compare ? [current] : [current, this.previous]) {
        if (!range || range.items.length !== this.period) continue;
        const key = [video ?? '', this.period, range.end].join(':');
        if (reports.has(key)) continue;
        reports.set(key, 'loading');
        void aggregate(auth, a.info.id, range.start, range.end, video)
          .then(
            (value) => reports.set(key, value),
            () => reports.set(key, 'failed'),
          )
          .finally(() => this.revision.update((n) => n + 1));
      }
    }
  }
  get stats() {
    return this.selected
      ? this.report(
          this.selected,
          this.days,
          this.customEnd ?? this.selected.days.at(-1)?.day,
          this.video?.id,
        )
      : undefined;
  }
  get zone() {
    return this.profile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  summary(a: Account) {
    const end = this.accounts
      .map((c) => c.days.at(-1)?.day)
      .filter((d): d is string => !!d)
      .sort()[0];
    return this.report(a, a.days, this.customEnd ?? end);
  }
  get previous() {
    const s = this.stats;
    return s
      ? this.report(this.selected!, this.days, shift(s.start, -1), this.video?.id)
      : undefined;
  }
  private videoSamples: Sample[] = [];
  private async samples(id: string, video = ''): Promise<Sample[]> {
    try {
      const r = await fetch(
        '/api/channels/' + encodeURIComponent(id) + '/samples?video=' + encodeURIComponent(video),
      );
      return r.ok ? await r.json() : [];
    } catch {
      return [];
    }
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
        : this.backend
          ? ((this.video ? this.videoSamples : this.selected!.samples) ?? [])
          : history(this.selected!.info.id, this.video?.id),
      c.counts,
    );
  }
  compared: string[] = [];
  toggleVideo(id: string) {
    this.compared = this.compared.includes(id)
      ? this.compared.filter((x) => x !== id)
      : [...this.compared, id].slice(0, 4);
  }
  get ranking() {
    const list = this.sorted;
    const available = list.flatMap((v) => (v.counts.views == null ? [] : [v.counts.views]));
    const mean = available.reduce((n, v) => n + v, 0) / available.length;
    return list.map((v, i) => ({
      position: i + 1,
      id: v.id,
      title: v.title,
      date: v.date,
      views: v.counts.views,
      likes: v.counts.likes,
      comments: v.counts.comments,
      relative: mean > 0 && v.counts.views != null ? v.counts.views / mean : undefined,
    }));
  }
  exportData(format: 'csv' | 'json') {
    const channel = this.selected!.info.id;
    const rows =
      this.tab === 'content'
        ? this.ranking.map((row) => ({ channel, ...row }))
        : (this.tab === 'compare' ? this.accounts : [this.selected!]).flatMap((a) => {
            const stats = this.tab === 'compare' ? this.summary(a) : this.stats;
            return (stats?.items ?? []).map((d) => ({
              channel: a.info.id,
              video: this.tab === 'compare' ? '' : (this.video?.id ?? ''),
              ...d,
              net: d.subscribersGained - d.subscribersLost,
              interactions: d.likes + d.comments + d.shares,
            }));
          });
    if (!rows.length) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([format === 'csv' ? csv(rows) : JSON.stringify(rows, null, 2)], {
        type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json',
      }),
    );
    link.download = 'schizosync-' + channel + '-' + this.tab + '.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  get sorted() {
    return (
      this.selected?.list
        .filter((v) => !this.filter || v.privacy === this.filter)
        .filter((v) => v.title.toLowerCase().includes(this.search.toLowerCase()))
        .sort((a, b) => {
          const direction = this.ascending ? 1 : -1;
          if (this.order === 'date') return direction * a.date.localeCompare(b.date);
          const key = this.order as 'views' | 'likes' | 'comments';
          const x = a.counts[key],
            y = b.counts[key];
          if (x == null || y == null) return Number(x == null) - Number(y == null);
          return direction * (x - y);
        }) ?? []
    );
  }
  async run(fn: () => Promise<void>, phase?: () => DiagnosticOperation) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await fn();
    } catch (e) {
      reportDiagnostic(phase?.() ?? 'youtube.dashboard', e);
      this.error.set(this.reason(e));
    } finally {
      this.sending.set('');
      this.pruneSessions();
      this.busy.set(false);
      this.loadTotals();
    }
  }
  setup() {
    return this.run(async () => {
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(this.client.trim()))
        throw Error('Client ID');
      this.client = this.client.trim();
      await loadGoogle();
      if (!this.appClient) localStorage.setItem(prefix + 'client', this.client);
      this.ready.set(true);
    });
  }
  choose(a: Account) {
    this.dimension = undefined;
    this.compared = [];
    this.selected = a;
    if (a.auth) this.sessions.select(a.info.id);
    this.video = undefined;
    this.videoDays = [];
    this.pick(this.editor ? this.draft?.id || '' : '');
    this.filter = '';
    this.search = '';
    this.error.set('');
    this.loadTotals();
  }
  examples() {
    this.accounts = [demo(1), demo(2)];
    this.choose(this.accounts[0]);
    this.tab = 'home';
  }
  private readonly directoryKey = prefix + 'channels';
  savedChannels: SavedChannel[] = this.backend
    ? []
    : readDirectory(localStorage.getItem(this.directoryKey));
  pending?: Account;
  expected?: SavedChannel;
  editing?: SavedChannel;
  alias = '';
  localId = '';
  skipInfo = localStorage.getItem(prefix + 'skipInfo') === '1';
  guide = false;
  newConnection = false;
  get localChannels() {
    return this.db.profiles
      .filter((p) => !p.archived)
      .flatMap((p) =>
        p.channels
          .filter((c) => !c.archived && c.network === 'YouTube')
          .map((c) => ({ id: c.id, name: c.name, label: p.name + ' · ' + c.name })),
      );
  }
  account(id: string) {
    return this.accounts.find((a) => a.info.id === id && a.auth);
  }
  saved(id: string) {
    return this.savedChannels.find((c) => c.id === id);
  }
  private storeChannels(rows: SavedChannel[]) {
    if (!this.backend) localStorage.setItem(this.directoryKey, JSON.stringify(rows));
    this.savedChannels = rows;
  }
  private reason(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('youtubeSignupRequired') || msg === 'noChannel')
      return this.l(
        'O YouTube não encontrou um canal nesta identidade. Escolha outra conta de marca.',
        'No channel for this identity. Choose another Brand Account.',
        'No hay canal para esta identidad. Elige otra cuenta de marca.',
      );
    if (msg === 'linked')
      return this.l(
        'Esse canal local já tem um vínculo. Remova o vínculo anterior nas configurações.',
        'This local channel is already linked. Unlink it first in settings.',
        'Este canal ya está vinculado. Elimina el vínculo anterior en configuración.',
      );
    if (msg === 'date') return this.dateHint;
    if (msg === 'invalid')
      return this.l(
        'Confira o título (1 a 100 caracteres), a descrição e o público infantil.',
        'Check title (1–100 characters), description and audience.',
        'Comprueba título (1–100 caracteres), descripción y audiencia.',
      );
    if (msg === 'access_denied')
      return this.l(
        'Autorização não concluída. Confira o canal e as permissões no Google.',
        'Check the channel and permissions in Google.',
        'Revisa el canal y los permisos en Google.',
      );
    if (msg.startsWith('permission') || msg.includes('Failed to fetch') || msg.includes('timeout'))
      return this.l(
        'Não foi possível verificar o acesso. Confira a sessão e a conexão.',
        'Check your session and connection.',
        'Comprueba la sesión y la conexión.',
      );
    if (msg === 'workspace_session')
      return this.l(
        'A sessão do SchizoSync encerrou. Entre na conta do aplicativo para acessar seus canais.',
        'Your SchizoSync session ended. Sign in to the app to access your channels.',
        'La sesión de SchizoSync terminó. Inicia sesión en la aplicación para acceder a tus canales.',
      );
    if (msg === 'grant_unreadable')
      return this.l(
        'Não foi possível recuperar a autorização salva. Reconecte somente este canal.',
        'The saved authorization could not be recovered. Reconnect this channel.',
        'No se pudo recuperar la autorización guardada. Vuelve a conectar este canal.',
      );
    if (msg === 'channel_mismatch')
      return this.l(
        'O Google retornou outro canal. Reconecte escolhendo a identidade deste canal.',
        'Google returned a different channel. Reconnect using this channel’s identity.',
        'Google devolvió otro canal. Conecta de nuevo con la identidad de este canal.',
      );
    if (msg === 'reconnect' || /^(API )?401/.test(msg))
      return this.l(
        'Acesso expirado ou revogado. Reconecte o canal.',
        'Access expired or revoked. Reconnect the channel.',
        'Acceso caducado o revocado. Vuelve a conectar el canal.',
      );
    if (/popup_closed|access_denied|OAuth/.test(msg))
      return this.l(
        'Autorização cancelada ou recusada.',
        'Authorization canceled or denied.',
        'Autorización cancelada o rechazada.',
      );
    if (msg.includes('popup_failed'))
      return this.l(
        'Permita pop-ups para este site e tente novamente.',
        'Allow pop-ups and try again.',
        'Permite ventanas emergentes e inténtalo de nuevo.',
      );
    if (msg.includes('quotaExceeded'))
      return this.l(
        'Cota do YouTube atingida. Tente mais tarde.',
        'YouTube quota exceeded. Try later.',
        'Cuota agotada. Inténtalo más tarde.',
      );
    if (msg === 'channel / draft')
      return this.l(
        'Envio bloqueado. O canal ou o rascunho mudou. Confira o destino antes de tentar de novo.',
        'Upload blocked. Channel or draft changed. Check the destination.',
        'Envío bloqueado. El canal o borrador cambió. Revisa el destino.',
      );
    if (msg === 'channel')
      return this.l(
        'Confira se escolheu o canal correto.',
        'Check the selected channel.',
        'Verifica el canal elegido.',
      );
    if (/^(API )?429|^Retry-After/.test(msg))
      return this.l(
        'Muitas solicitações. Tente mais tarde.',
        'Too many requests. Try later.',
        'Demasiadas solicitudes. Inténtalo más tarde.',
      );
    if (/^(API )?403/.test(msg))
      return this.l(
        'Confira as permissões do canal no Google.',
        'Check channel permissions in Google.',
        'Revisa los permisos del canal en Google.',
      );
    if (/^(Location|Range|Upload interrupted|videoId|SRT |empty)/.test(msg))
      return this.l(
        'Confira o envio e os anexos no YouTube Studio antes de tentar novamente.',
        'Check the upload and attachments in YouTube Studio before retrying.',
        'Comprueba el envío y los adjuntos en YouTube Studio antes de reintentar.',
      );
    if (e instanceof TypeError || /^(API |\d{3}\b|report$|request$)/.test(msg))
      return this.l(
        'O YouTube não concluiu a solicitação. Tente novamente mais tarde.',
        'YouTube could not complete the request. Try again later.',
        'YouTube no completó la solicitud. Inténtalo más tarde.',
      );
    return msg;
  }
  startConnection(row?: SavedChannel) {
    if (this.backend) {
      location.assign(
        !this.signedIn
          ? '/login'
          : row
            ? '/connect?channel=' + encodeURIComponent(row.id)
            : '/connect',
      );
      return;
    }
    this.error.set('');
    this.newConnection = false;
    const active = row && this.account(row.id);
    if (active && !this.expired(active)) {
      this.choose(active);
      this.tab = 'home';
      return;
    }
    this.expected = row;
    if (!this.skipInfo) {
      this.guide = true;
      return;
    }
    return this.proceed();
  }
  async proceed() {
    this.guide = false;
    if (this.skipInfo) localStorage.setItem(prefix + 'skipInfo', '1');
    else localStorage.removeItem(prefix + 'skipInfo');
    await this.begin();
  }
  cancelConnection() {
    this.pending = undefined;
    this.editing = undefined;
    this.expected = undefined;
    this.guide = false;
    this.error.set('');
  }
  configureRow(row: SavedChannel) {
    this.editing = row;
    this.alias = row.alias;
    this.localId = row.localId;
    this.error.set('');
  }
  confirmChannel() {
    return this.run(() => this.acceptChannel());
  }
  private async acceptChannel() {
    const a = this.pending;
    if (!a && !this.editing) return;
    if (a && this.expired(a)) throw Error('401');
    const row = a
      ? entry(a.info, this.alias, this.localId)
      : { ...this.editing!, alias: this.alias.trim(), localId: this.localId };
    if (
      row.localId &&
      !this.localChannels.some((c) => c.id === row.localId) &&
      row.localId !== this.saved(row.id)?.localId
    )
      throw Error('channel');
    this.storeChannels(upsert(this.savedChannels, row));
    if (this.backend) {
      this.db.bindings = [
        ...(this.db.bindings ?? []).filter((link) => link.id !== row.id),
        { id: row.id, alias: row.alias, localId: row.localId },
      ];
      this.save.emit();
    }
    this.cancelConnection();
    if (!a) return;
    if (a.auth) this.sessions.save(a.info.id, a.auth);
    if (this.sample) this.accounts = [];
    this.accounts = [...this.accounts.filter((x) => x.info.id !== a.info.id), a];
    this.choose(a);
    this.tab = 'home';
    this.newConnection = true;
    await this.sync(a, true);
  }
  connect() {
    return this.run(async () => {
      const auth = await authorize(this.client);
      const info = await identity(auth);
      if (this.expected && info.id !== this.expected.id) {
        throw Error(
          this.l('Você escolheu ', 'You chose ', 'Elegiste ') +
            info.title +
            this.l('. Esperado: ', '. Expected: ', '. Se esperaba: ') +
            this.expected.title +
            '.',
        );
      }
      const saved = this.saved(info.id);
      this.alias = saved?.alias || '';
      const candidates = this.localChannels.filter(
        (c) => sameChannel(c.name, info) && !this.savedChannels.some((r) => r.localId === c.id),
      );
      this.localId = saved?.localId ?? (candidates.length === 1 ? candidates[0].id : '');
      this.pending = { auth, info, days: [], list: [], issue: '' };
      if (this.expected && saved) {
        this.localId = saved.localId;
        await this.acceptChannel();
      }
    });
  }
  forget(row: SavedChannel, confirmed = false) {
    if (
      !confirmed &&
      !confirm(
        this.l(
          'Esquecer neste navegador e apagar medições de ',
          'Forget and clear local measurements for ',
          'Olvidar y eliminar mediciones de ',
        ) +
          row.title +
          '?',
      )
    )
      return;
    this.sessions.remove(row.id);
    for (const key of Object.keys(localStorage))
      if (key.startsWith(this.uploadKey(row.id, ''))) localStorage.removeItem(key);
    this.storeChannels(this.savedChannels.filter((c) => c.id !== row.id));
    if (this.backend && this.db.bindings) {
      this.db.bindings = this.db.bindings.filter((link) => link.id !== row.id);
      this.save.emit();
    }
    for (const key of Object.keys(localStorage))
      if (key.startsWith(historyKey(row.id))) localStorage.removeItem(key);
    const a = this.account(row.id);
    if (a) this.disconnect(a);
  }
  disconnect(a: Account) {
    if (this.interrupted?.key.startsWith(this.uploadKey(a.info.id, '')))
      this.interrupted = undefined;
    this.sessions.remove(a.info.id);
    this.newConnection = false;
    this.accounts = this.accounts.filter((x) => x !== a);
    if (this.lastChannel === a.info.id) {
      this.lastId = this.receipt = '';
      this.retry = {};
    }
    if (this.accounts.length) {
      if (this.selected === a) this.choose(this.accounts[0]);
    } else {
      this.selected = undefined;
      this.tab = 'settings';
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
      const saved = this.saved(info.id);
      if (saved)
        this.storeChannels(upsert(this.savedChannels, entry(info, saved.alias, saved.localId)));
    }
    if (a === this.selected) this.dimension = undefined;
    a.issue = '';
    a.reports = undefined;
    a.incomplete = true;
    if (auth.serverId) a.samples = await this.samples(a.info.id);
    else this.remember(a);
    try {
      await this.page(a, false);
    } catch (e) {
      a.issue = this.reason(e);
    }
    try {
      a.days = await daily(auth, a.info.id);
    } catch (e) {
      a.days = [];
      a.issue += ' Analytics: ' + this.reason(e);
    }
    if (!auth.serverId && auth.until > Date.now() && !a.issue) this.sessions.cache(a);
    if (this.selected === a && this.video) {
      const updated = a.list.find((v) => v.id === this.video?.id);
      if (updated) await this.detail(updated);
      else this.video = undefined;
    }
  }
  refresh() {
    return this.run(() => this.sync(this.selected!));
  }
  countMore() {
    const a = this.selected!;
    return this.run(async () => {
      for (let i = 0; i < 5 && a.next; i++) await this.page(a, true);
    });
  }
  more() {
    return this.run(() => this.page(this.selected!, true));
  }
  async page(a: Account, more: boolean) {
    const result = await videos(a.auth!, a.info, more ? a.next : '');
    if (!more && a === this.selected)
      this.compared = this.compared.filter((id) => result.items.some((v) => v.id === id));
    a.incomplete = result.missing || (more && !!a.incomplete);
    a.next = result.next;
    a.list = more ? [...a.list, ...result.items] : result.items;
    if (!this.backend) for (const v of result.items) this.remember(a, v);
  }
  open(v: Entity) {
    this.tab = 'home';
    window.scrollTo(0, 0);
    return this.run(() => this.detail(v));
  }
  async detail(v: Entity) {
    this.dimension = undefined;
    this.video = v;
    this.videoDays = [];
    const a = this.selected!;
    this.videoSamples = a.auth?.serverId ? await this.samples(a.info.id, v.id) : [];
    this.videoDays = a.auth
      ? await daily(a.auth, a.info.id, v.id)
      : a.days.map((d) => ({ ...d, views: Math.floor(d.views / 10) }));
  }
  get profile() {
    return this.db.profiles.find((p) => p.id === this.activeProfile && !p.archived);
  }
  get post() {
    const draft = this.draft;
    return draft?.id === this.postId && this.target(draft) ? draft : undefined;
  }
  fields(p: Post) {
    return effective(p, this.profile, 'YouTube');
  }
  target(p: Post) {
    return destination(p, this.profile, 'YouTube');
  }
  pick(id: string) {
    this.postId = id;
    const c = this.post && this.target(this.post);
    this.language = c?.language || this.profile?.language || 'pt-BR';
    this.draftDate = this.post ? this.fields(this.post).data || '' : '';
    this.privacy =
      this.draftDate && !this.privateOnly ? 'schedule' : this.defaultPrivacy(c?.visibility);
  }
  private defaultPrivacy(channel?: string) {
    if (this.privateOnly) return 'private';
    const value = channel || this.profile?.visibility;
    return value === 'public' || value === 'unlisted' ? value : 'private';
  }
  get kids() {
    return this.post?.plan.redes.YouTube?.feitoParaCriancas === 'sim' ? 'yes' : 'no';
  }
  setKids(kids: 'yes' | 'no') {
    const settings = this.post?.plan.redes.YouTube;
    if (!settings) return;
    settings.feitoParaCriancas = kids === 'yes' ? 'sim' : 'nao';
    this.error.set('');
    this.draftChanged.emit();
  }
  description(p: Post) {
    const f = this.fields(p);
    return [f.descricao, f.hashtags].filter(Boolean).join('\n\n');
  }
  matches(p: Post, account = this.selected) {
    return !!account && matchesChannel(this.savedChannels, this.target(p), account.info);
  }
  progress = signal<number | null>(null);
  private interrupted?: Transfer & { key: string; signature: string; marker: string };
  private uploadKey(id: string, post: string) {
    return 'schizosync.upload:' + id + ':' + post;
  }
  canResume(p: Post) {
    return (
      !!this.interrupted?.location &&
      !this.interrupted.uncertain &&
      this.interrupted.key === this.uploadKey(this.selected!.info.id, p.id)
    );
  }
  pendingUpload(p: Post) {
    return !!localStorage
      .getItem(this.uploadKey(this.selected!.info.id, p.id))
      ?.startsWith('pending:');
  }
  clearUpload(p: Post) {
    const key = this.uploadKey(this.selected!.info.id, p.id);
    if (
      !confirm(
        this.l(
          'Conferiu no Studio que o vídeo não foi criado? Descartar a retomada?',
          'Checked Studio for duplicates? Discard resume?',
          '¿Verificaste Studio? ¿Descartar la reanudación?',
        ),
      )
    )
      return;
    void this.run(() =>
      navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
        if (!lock) throw Error('Upload');
        if (this.backend) {
          const res = await fetch(publishPath(this.selected!.info.id, p.id) + 'pending', {
            method: 'DELETE',
            headers: { 'X-SchizoSync': '1' },
          });
          if (!res.ok) throw Error('API ' + res.status);
        }
        if (localStorage.getItem(key)?.startsWith('pending:')) localStorage.removeItem(key);
        if (this.interrupted?.key === key) this.interrupted = undefined;
        this.progress.set(null);
        this.receipt = '';
      }),
    );
  }
  readonly sending = signal('');
  private async permission(id: string, post: string, srt: boolean) {
    this.sending.set(
      this.l(
        'Verificando permissão de envio…',
        'Checking upload permission…',
        'Verificando permiso…',
      ),
    );
    const prompt = () =>
      this.sending.set(
        this.l(
          'Conclua a autorização na janela do Google.',
          'Complete authorization in the Google window.',
          'Completa la autorización en Google.',
        ),
      );
    if (this.backend) return serverGrant(id, post, srt, prompt);
    prompt();
    return authorize(this.client, true, srt);
  }
  changePrivacy(p: Post, value: string) {
    this.privacy = value;
    const preferred = this.target(p)?.time || this.profile?.time;
    if (value !== 'schedule' || this.fields(p).data || !preferred) return;
    const date = new Intl.DateTimeFormat('sv-SE', {
      timeZone: this.zone,
      dateStyle: 'short',
    }).format(Date.now());
    this.schedule(p, date + 'T' + preferred);
  }
  scheduleInvalid(p: Post) {
    this.clock();
    return (
      this.privacy === 'schedule' &&
      !(scheduleInstant(this.fields(p).data, this.zone) > Date.now() + 60000)
    );
  }
  get dateHint() {
    return this.l(
      'Escolha uma data válida nesse fuso, com mais de um minuto de antecedência, ou altere a privacidade.',
      'Choose a valid time in this zone more than one minute ahead or change visibility.',
      'Elige una hora válida en esta zona con más de un minuto de antelación o cambia la visibilidad.',
    );
  }
  schedule(p: Post, value: string) {
    const network = p.plan.redes.YouTube;
    if (network?.data && !value) delete network.data;
    else if (network?.data) network.data = value;
    else p.plan.data = value;
    p.updated = new Date().toISOString();
    this.draftDate = this.fields(p).data || '';
    this.privacy = this.privateOnly ? 'private' : 'schedule';
    this.error.set('');
    this.draftChanged.emit();
  }
  sent(p: Post) {
    return (
      !!this.queueJob(p) ||
      this.lastPost === p.id ||
      ['sent', 'scheduled', 'published'].includes(p.states.YouTube || '')
    );
  }
  publish() {
    if (this.busy()) return;
    this.uploadActive.emit(true);
    let phase: DiagnosticOperation = 'youtube.publish.validation';
    return this.run(
      async () => {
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
        if (!urls.video)
          throw Error(
            this.l(
              'Anexe o vídeo no editor. Após recarregar a página, selecione o arquivo novamente.',
              'Attach the video again after reloading the editor.',
              'Vuelve a adjuntar el vídeo después de recargar el editor.',
            ),
          );
        if (!a.auth || !this.matches(p) || this.sent(p))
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
        if (urls.srt && !/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(lang))
          throw Error(this.t.language);
        if (this.interrupted && this.interrupted.key !== this.uploadKey(a.info.id, p.id))
          throw Error(
            this.l(
              'Conclua ou descarte o envio anterior.',
              'Finish or discard the previous upload.',
              'Completa o descarta el envío anterior.',
            ),
          );
        const meta = metadata(
          f.titulo,
          this.description(p),
          this.privacy,
          this.kids,
          f.data,
          Date.now(),
          this.zone,
        );
        if (
          !confirm(
            [
              a.info.title,
              a.info.handle,
              meta.snippet.title,
              p.files.video,
              p.files.cover,
              p.files.srt,
              meta.status.publishAt
                ? this.l(
                    'Agendar publicação pública para',
                    'Schedule public release for',
                    'Programar publicación pública para',
                  ) +
                  ' ' +
                  new Date(meta.status.publishAt).toLocaleString(this.lang, {
                    timeZone: this.zone,
                  }) +
                  ' · ' +
                  this.zone
                : this.privacy === 'public'
                  ? this.l('Publicar agora', 'Publish now', 'Publicar ahora')
                  : (this.privacy === 'private' ? this.t.private : this.t.unlisted) +
                    this.l(' · Sem agendamento', ' · Not scheduled', ' · Sin programar'),
              this.l(
                'Ao confirmar, declaro que o vídeo segue as Diretrizes da Comunidade do YouTube.',
                'By confirming, I certify that this video follows the YouTube Community Guidelines.',
                'Al confirmar, declaro que el vídeo cumple las Normas de la Comunidad de YouTube.',
              ),
              this.l('Enviar ao YouTube?', 'Upload to YouTube?', '¿Enviar a YouTube?'),
            ]
              .filter(Boolean)
              .join('\n'),
          )
        )
          return;
        phase = 'youtube.publish.permission';
        const auth = await this.permission(
          a.info.id,
          p.id,
          !!urls.srt || (this.backend && !!meta.status.publishAt),
        );
        phase = 'youtube.publish.validation';
        this.sending.set(
          this.l(
            'Validando vídeo e destino…',
            'Checking video and destination…',
            'Verificando vídeo y destino…',
          ),
        );
        const get = async (url: string) => {
          if (!url.startsWith('blob:') && !(this.backend && isLocalMediaUrl(url)))
            throw Error('URL');
          const response = await fetch(url, { redirect: 'error' });
          if (!response.ok) throw Error('API ' + response.status);
          return response.blob();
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
                Date.now(),
                this.zone,
              ),
            )
        )
          throw Error('channel / draft');
        if (this.backend && !this.interrupted) {
          const target = this.target(p);
          if (!target || !this.prepareQueue) throw Error('channel binding');
          await this.prepareQueue(a.info.id, target.id);
          const form = new FormData();
          form.set(
            'metadata',
            JSON.stringify({
              post: p.id,
              channel: a.info.id,
              profile: p.profile,
              target: target.id,
              metadata: meta,
              language: lang,
              date: f.data,
              description: f.descricao,
              hashtags: f.hashtags,
              timezone: this.zone,
              paths: p.plan.arquivos,
            }),
          );
          form.set('video', video, p.files.video);
          if (cover) form.set('cover', cover, p.files.cover);
          if (srt) form.set('srt', srt, p.files.srt);
          phase = 'youtube.publish.transfer';
          this.sending.set(
            this.l(
              'Guardando arquivos no servidor…',
              'Staging files on the server…',
              'Guardando archivos en el servidor…',
            ),
          );
          const response = await fetch('/api/youtube/jobs/', {
            method: 'POST',
            headers: { 'X-SchizoSync': '1' },
            body: form,
            redirect: 'error',
          });
          if (!response.ok) throw Error('API ' + response.status);
          this.lastChannel = a.info.id;
          this.lastId = '';
          this.receipt = this.l(
            'Envio na fila. Você já pode fechar esta aba.',
            'Upload queued. You can close this tab.',
            'Envío en cola. Ya puedes cerrar esta pestaña.',
          );
          await this.loadJobs();
          return;
        }
        this.lastChannel = a.info.id;
        this.lastId = '';
        this.receipt = this.l(
          'Enviando. Se houver interrupção, confira o Studio antes de repetir.',
          'Uploading. Check Studio before retrying.',
          'Enviando. Revisa Studio antes de repetir.',
        );
        const key = this.uploadKey(a.info.id, p.id);
        const signature = JSON.stringify([meta, urls, lang]);
        await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
          const state =
            this.interrupted?.key === key
              ? this.interrupted
              : ({ key, signature, marker: 'pending:' + crypto.randomUUID() } as Transfer & {
                  key: string;
                  signature: string;
                  marker: string;
                });
          const saved = localStorage.getItem(key);
          if (
            !lock ||
            ((saved || state.location) &&
              (saved !== state.marker ||
                !state.location ||
                state.uncertain ||
                state.signature !== signature))
          ) {
            this.receipt = '';
            throw Error(
              this.l(
                'Envio já iniciado. Confira o Studio antes de repetir. Para retomar, mantenha os arquivos e dados originais.',
                'Upload already started. Check Studio. Resume with original files and metadata.',
                'Envío ya iniciado. Revisa Studio. Reanuda con los archivos y datos originales.',
              ),
            );
          }
          localStorage.setItem(key, state.marker);
          this.sending.set(
            this.l('Enviando ao YouTube…', 'Uploading to YouTube…', 'Enviando a YouTube…'),
          );
          this.progress.set(0);
          phase = 'youtube.publish.transfer';
          let result;
          try {
            result = await sendVideo(auth, meta, video, state, (n) => this.progress.set(n));
            if (result.snippet.channelId !== a.info.id) throw Error('channel');
            localStorage.setItem(key, result.id);
            this.interrupted = undefined;
          } catch (e) {
            if (!this.backend && !state.location && !state.uncertain) localStorage.removeItem(key);
            else if (state.location && !state.uncertain) this.interrupted = state;
            else this.interrupted = undefined;
            this.receipt = this.l(
              'Envio sem confirmação. Confira em YouTube → Acompanhar envios.',
              'Upload not confirmed. Check YouTube → Track uploads.',
              'Envío sin confirmar. Revisa YouTube → Seguir envíos.',
            );
            if (
              record(this.db, p, 'YouTube', this.backend ? 'unconfirmed' : 'failed', this.receipt)
            )
              this.save.emit();
            if (e instanceof Error && e.message === 'Location')
              throw Error(
                this.l(
                  'O navegador não disponibilizou a retomada. Tente um vídeo de até 64 MB.',
                  'Resume unavailable. Try a video up to 64 MB.',
                  'Reanudación no disponible. Prueba un vídeo de hasta 64 MB.',
                ),
                { cause: e },
              );
            throw e;
          } finally {
            this.progress.set(null);
          }

          this.sending.set(
            this.l(
              'Vídeo recebido. Conferindo processamento…',
              'Received. Checking processing…',
              'Recibido. Comprobando el procesamiento…',
            ),
          );
          this.lastId = result.id;
          this.lastPost = p.id;
          this.lastChannel = a.info.id;
          this.retry = { cover, srt };
          this.attachmentsPending.emit(cover || srt ? p.id : '');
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
          phase = 'youtube.publish.verify';
          await this.verify(auth, p);
        });
      },
      () => phase,
    ).finally(() => this.uploadActive.emit(false));
  }
  captionLanguage = '';
  check() {
    return this.run(
      async () => {
        const a = this.selected!;
        if (!a.auth || a.info.id !== this.lastChannel) return;
        const auth =
          this.retry.srt || this.retry.cover
            ? await this.permission(a.info.id, this.lastPost, !!this.retry.srt)
            : a.auth;
        if ((await identity(auth)).id !== this.lastChannel) throw Error('channel');
        await this.verify(auth);
      },
      () => 'youtube.publish.verify',
    );
  }
  async verify(
    auth: Auth,
    p = this.draft?.id === this.lastPost
      ? this.draft
      : this.db.posts.find((post) => post.id === this.lastPost),
  ) {
    const v = await checkVideo(auth, this.lastId);
    if (!v || v.id !== this.lastId || v.snippet.channelId !== this.lastChannel)
      throw Error('videoId');
    this.receipt = [
      v.status.publishAt
        ? this.l('Agendado no YouTube', 'Scheduled on YouTube', 'Programado en YouTube')
        : this.l(
            'Vídeo recebido pelo YouTube',
            'YouTube received the video',
            'Vídeo recibido por YouTube',
          ),
      v.status.publishAt ? '' : this.visibilityName(v.status.privacyStatus),
      v.status.uploadStatus === 'processed'
        ? this.l('Processamento concluído', 'Processing complete', 'Procesamiento completado')
        : v.status.uploadStatus === 'uploaded'
          ? this.l('Em processamento', 'Processing', 'En proceso')
          : this.l(
              'Confira o vídeo no Studio',
              'Check video in Studio',
              'Revisa el vídeo en Studio',
            ),
      v.status.publishAt ? new Date(v.status.publishAt).toLocaleString(this.lang) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (
      p &&
      v.status.uploadStatus === 'processed' &&
      v.status.privacyStatus === 'public' &&
      p.states.YouTube === 'sent' &&
      record(this.db, p, 'YouTube', 'published', this.receipt)
    )
      this.save.emit();
    if (['failed', 'rejected', 'deleted'].includes(v.status.uploadStatus)) {
      if (p && record(this.db, p, 'YouTube', 'failed', this.receipt)) this.save.emit();
      this.retry = {};
      this.attachmentsPending.emit('');
      throw Error(this.receipt);
    }
    if (v.status.uploadStatus !== 'processed') return;
    if (this.retry.cover) {
      await addCover(auth, v.id, this.retry.cover);
      delete this.retry.cover;
    }
    if (this.retry.srt) {
      await addCaption(auth, v.id, this.retry.srt, this.captionLanguage);
      delete this.retry.srt;
    }
    this.attachmentsPending.emit('');
  }
}

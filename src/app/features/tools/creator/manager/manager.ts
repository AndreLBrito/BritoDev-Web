import {
  canRemember,
  chooseMedia,
  linkLocalMedia,
  mediaRef,
  moveMediaRef,
  recover,
  reference,
  type LocalHandle,
  type Reference,
} from './local-media';
import { Youtube } from './youtube';
import {
  automaticYouTube,
  enabledNetworks,
  localServer,
  publicLocalMode,
  serverMode,
} from './runtime';
import { readDirectory } from './youtube-directory';
import { prepareProfile } from './workspace';
import { flushDiagnostics, reportDiagnostic } from './diagnostics';
import {
  editorSections,
  readEditorDraft,
  removeEditorDraft,
  writeEditorDraft,
  type EditorSection,
} from './editor-storage';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectorRef, Component, inject, signal, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  LucideCalendarDays,
  LucideBriefcaseBusiness,
  LucideClock3,
  LucideBell,
  LucideCircleAlert,
  LucideDownload,
  LucideListChecks,
  LucideLayers,
  LucideChartColumn,
  LucideBraces,
  LucideArrowRight,
  LucideSquarePen,
  LucideArrowUpRight,
  LucideUpload,
  LucideSearch,
  LucideTrash2,
  LucideX,
} from '@lucide/angular';
import { LanguageService, type SupportedLanguage } from '../../../../shared/i18n/language.service';
import media from '../../../../shared/i18n/media-pages.json';
import images from '../../../../shared/i18n/image-pages.json';
import {
  blank,
  content,
  networks,
  keys,
  fileKeys,
  UnknownPlanField,
  readPlan,
  serialize,
  calendar,
  type Network,
} from '../plan';
import { ServerRepository, BrowserRepository, type WorkspaceRepository } from './storage';
import {
  groupFiles,
  empty,
  createProfile,
  createChannel,
  createPost,
  destination,
  effective,
  localDay,
  dates,
  normalized,
  restore,
  resolveProfile,
  record,
  publicationLink,
  stages,
  kinds,
  type Post,
  type Profile,
  type Channel,
  type Kind,
  type Stage,
  type Workspace,
} from './workspace';
import { words } from './words';
import {
  publicationAttention,
  publicationDiagnostic,
  readQueueJobs,
  type QueueJob,
} from './publication-attention';
@Component({
  selector: 'app-manager',
  imports: [
    DatePipe,
    FormsModule,
    Youtube,
    NgTemplateOutlet,
    LucideCalendarDays,
    LucideBriefcaseBusiness,
    LucideClock3,
    LucideBell,
    LucideCircleAlert,
    LucideDownload,
    LucideListChecks,
    LucideLayers,
    LucideChartColumn,
    LucideBraces,
    LucideArrowRight,
    LucideSquarePen,
    LucideArrowUpRight,
    LucideUpload,
    LucideSearch,
    LucideTrash2,
    LucideX,
  ],
  templateUrl: './manager.html',
  styleUrls: [
    './manager.scss',
    './page-tools.scss',
    './calendar.scss',
    './preferences.scss',
    './publications.scss',
    './editor.scss',
  ],
})
export class Manager implements OnDestroy {
  private readonly changeDetector = inject(ChangeDetectorRef);
  readonly i18n = inject(LanguageService);
  readonly lang = inject(ActivatedRoute).snapshot.data['language'] as SupportedLanguage;
  readonly t = words(this.lang);
  readonly server = serverMode ? new ServerRepository() : undefined;
  readonly localMedia = localServer && serverMode;
  readonly repository: WorkspaceRepository = this.server ?? new BrowserRepository();
  readonly productNotices = [
    {
      id: 'guest-tools',
      kind: this.t.notificationUpdate,
      title: this.t.guestToolsTitle,
      body: this.t.guestToolsNotice,
    },
    {
      id: 'editor-draft',
      kind: this.t.notificationTip,
      title: this.t.editorDraftTitle,
      body: this.t.editorDraftNotice,
    },
  ] as const;
  private readonly noticeReads = signal<Record<string, readonly string[]>>({});
  private get noticeScope() {
    return this.server?.account || 'local';
  }
  private get readNoticeIds(): readonly string[] {
    const scope = this.noticeScope;
    const marked = this.noticeReads()[scope];
    if (marked) return marked;
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem('social.notices.v1.' + scope) || '[]',
      );
      return Array.isArray(stored)
        ? stored.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  }
  get unreadNotices() {
    const read = this.readNoticeIds;
    return this.productNotices.filter(({ id }) => !read.includes(id)).length;
  }
  isNoticeUnread(id: string) {
    return !this.readNoticeIds.includes(id);
  }
  markNoticesRead(id?: string) {
    const scope = this.noticeScope;
    const read = id
      ? [...new Set([...this.readNoticeIds, id])]
      : this.productNotices.map((notice) => notice.id);
    this.noticeReads.update((previous) => ({ ...previous, [scope]: read }));
    try {
      localStorage.setItem('social.notices.v1.' + scope, JSON.stringify(read));
    } catch {
      // Keep the read state in this tab when browser storage is unavailable.
    }
  }
  readonly sessions = signal<{ id: string; current: boolean; agent: string; expires: string }[]>(
    [],
  );
  readonly usage = signal<
    { key: string; calls: number; units: number; limit: number; alert: boolean }[]
  >([]);
  readonly editorSections = editorSections;
  editorSection: EditorSection = 'editorContent';

  get editorShowsYouTube() {
    return (
      automaticYouTube &&
      this.view === 'edit' &&
      this.editorSection === 'editorPublish' &&
      this.network === 'YouTube'
    );
  }

  get attachmentCount() {
    return kinds.filter((kind) => !!this.post?.files[kind]).length;
  }

  showEditorSection(section: EditorSection) {
    if (this.uploading || this.editorSection === section) return;
    this.editorSection = section;
    this.previewTemplate = undefined;
    this.persistEditor();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  private source?: Window | null;
  previewTemplate?: { name: string; body: string };
  get saveLabel() {
    return this.server ? (this.server.pending ? this.t.saving : this.t.synced) : this.t.saved;
  }
  async account(admin: boolean) {
    try {
      const response = await fetch(admin ? '/api/usage' : '/api/sessions');
      if (!response.ok) throw Error();
      if (admin) this.usage.set(await response.json());
      else this.sessions.set(await response.json());
    } catch {
      this.message.set(this.t.loadError);
    }
  }
  async endSession(id: string, current: boolean) {
    if (!confirm(this.t.signOut + '?')) return;
    try {
      const r = await fetch(current ? '/api/logout' : '/api/sessions/' + id, {
        method: current ? 'POST' : 'DELETE',
        headers: { 'X-SchizoSync': '1' },
      });
      if (!r.ok) throw Error();
      if (current) location.reload();
      else this.sessions.update((rows) => rows.filter((row) => row.id !== id));
    } catch {
      this.message.set(this.t.conflict);
    }
  }
  private beforeLeave = (event: BeforeUnloadEvent) => {
    if (
      this.server?.pending ||
      (this.editorDirty && !this.editorStored) ||
      this.pendingMedia ||
      this.uploading ||
      this.pendingAttachmentPost
    ) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  private receive = (event: MessageEvent) => {
    if (
      !this.server?.account ||
      !this.source ||
      event.source !== this.source ||
      event.origin !== 'http://127.0.0.1:4282' ||
      event.data?.type !== 'workspace-transfer'
    )
      return;
    this.source = null;
    try {
      this.backup = restore(event.data.workspace);
      if (!this.backup.profiles.length && !this.backup.posts.length && !this.backup.events.length) {
        this.backup = undefined;
        this.message.set(this.t.emptyBrowser);
        return;
      }
      this.message.set(this.t.imported);
    } catch {
      this.message.set(this.t.conflict);
    }
  };
  async migrate(old: boolean) {
    if (old) {
      this.source = window.open(
        'http://127.0.0.1:4282/' + this.lang.toLowerCase() + '/social-manager/#transfer',
        '_blank',
      );
      return;
    }
    try {
      this.backup = await new BrowserRepository().load();
      if (!this.backup.profiles.length && !this.backup.posts.length && !this.backup.events.length) {
        this.backup = undefined;
        this.message.set(this.t.emptyBrowser);
        return;
      }
      this.message.set(this.t.imported);
    } catch {
      this.message.set(this.t.storage);
    }
  }
  readonly media = media.subtitles[this.lang].path;
  readonly images = images.editor[this.lang].path;
  readonly links = {
    YouTube: 'https://studio.youtube.com/',
    TikTok: 'https://www.tiktok.com/tiktokstudio/upload',
    Instagram: 'https://business.facebook.com/latest/home',
    Facebook: 'https://business.facebook.com/latest/home',
  };
  readonly zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  readonly networks = networks;
  readonly publicLocalMode = publicLocalMode;
  readonly automaticYouTube = automaticYouTube;
  readonly networkEnabled = (network: Network | '') =>
    !!network && enabledNetworks.includes(network);
  get networkComingSoon() {
    return this.lang === 'pt-BR'
      ? 'Ainda indisponível neste ambiente'
      : this.lang === 'es'
        ? 'Todavía no disponible en este entorno'
        : 'Unavailable in this environment';
  }
  readonly keys = keys;
  readonly kinds = kinds;
  readonly fileKeys = fileKeys;
  readonly stages = stages;
  readonly day = localDay;
  readonly tabs = [
    'queue',
    'attention',
    'edit',
    'profiles',
    'youtube',
    'library',
    'calendar',
    'history',
    'bridge',
    'notifications',
    'backup',
  ] as const;
  view: 'sessions' | 'admin' | (typeof this.tabs)[number] = 'queue';
  db = empty();
  ready = signal(false);
  saved = signal('');
  warning = signal(false);
  message = signal('');
  post?: Post;
  private editorBaseline = '';
  editorStored = true;
  private pendingMedia = 0;
  uploading = false;
  pendingAttachmentPost = '';
  network?: Network;
  channelNetwork: Network | '' = '';
  batchNetwork: Network | '' = '';
  editingChannel?: Channel;
  customFor?: Profile | Channel;
  customName = '';
  readonly languages = [
    'pt-BR',
    'pt-PT',
    'en',
    'es',
    'fr',
    'de',
    'it',
    'ja',
    'ko',
    'zh',
    'ar',
    'hi',
  ].map((code) => ({
    code,
    label: new Intl.DisplayNames([this.lang], { type: 'language' }).of(code) || code,
  }));
  readonly audiences: Record<string, string> = {
    decide: this.t.decide,
    public: this.t.everyone,
    restricted: this.t.restricted,
    private: this.t.private,
    unlisted: this.t.unlisted,
  };
  languageLabel(value: string) {
    return this.languages.find((x) => x.code === value)?.label || value || this.t.unspecified;
  }
  hasAudience(item: Channel | Profile) {
    return (
      item.visibility === 'public' ||
      ('network' in item && item.visibility === 'decide') ||
      ('network' in item && item.network === 'YouTube'
        ? ['unlisted', 'private'].includes(item.visibility)
        : item.visibility === 'restricted')
    );
  }
  audienceLabel(value: string) {
    return Object.hasOwn(this.audiences, value) ? this.audiences[value] : value || this.t.decide;
  }
  customLanguages(value: string) {
    return [
      ...new Set([
        ...this.db.languages,
        ...this.db.profiles.flatMap((p) => [p.language, ...p.channels.map((c) => c.language)]),
        value,
      ]),
    ].filter((x) => x && !this.languages.some((l) => l.code === x));
  }
  addLanguage(item: Profile | Channel) {
    const label = this.customName.trim();
    if (!label) return;
    const match =
      this.languages.find((l) => [l.code, l.label].some((v) => normalized(v) === normalized(label)))
        ?.code ?? this.customLanguages('').find((x) => normalized(x) === normalized(label));
    if (!match) this.db.languages.push(label);
    item.language = match ?? label;
    this.customFor = undefined;
    this.customName = '';
    this.save();
  }
  chooseLanguage(item: Profile | Channel, value: string | null) {
    this.customName = '';
    this.customFor = value === null ? item : undefined;
    if (value !== null) {
      item.language = value;
      this.save();
    }
  }

  channelName = '';
  profileName = '';
  tag = '';
  templateName = '';
  templateBody = '';
  yaml = '';
  stage: Stage | '' = '';
  note = '';
  externalUrl = '';
  readonly publicationLink = publicationLink;
  filterDate = '';
  query = '';
  workspaceQuery = '';
  filter = '';
  filterProfile = '';
  filterStage = '';
  anchor = new Date();
  week = false;
  backup?: Workspace;
  files = new Map<string, Partial<Record<Kind, string>>>();
  private workspaceRefreshTimer?: number;
  private refreshingWorkspace = false;
  private canRefreshWorkspace() {
    return (
      !this.closed &&
      this.ready() &&
      !document.hidden &&
      ['queue', 'history', 'calendar', 'attention'].includes(this.view) &&
      !this.warning() &&
      !this.uploading &&
      !this.editorDirty
    );
  }
  private refreshWorkspace = async () => {
    if (!this.server || this.refreshingWorkspace || !this.canRefreshWorkspace()) return;
    this.refreshingWorkspace = true;
    try {
      await this.server.refresh((data) => {
        if (!this.canRefreshWorkspace()) return false;
        if (this.post && this.isListed(this.post)) {
          const id = this.post.id;
          this.post = data.posts.find((post) => post.id === id);
        }
        this.db = data;
        this.changeDetector.markForCheck();
        return true;
      });
    } catch {
      // Keep the current list during a temporary connection failure.
    } finally {
      this.refreshingWorkspace = false;
    }
  };
  private icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  constructor() {
    if (this.icon) {
      this.icon.type = 'image/png';
      this.icon.href = 'icons/schizosync.png';
    }
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage('manager');
    if (!publicLocalMode && location.hash === '#youtube') this.view = 'youtube';
    window.addEventListener('beforeunload', this.beforeLeave);
    window.addEventListener('message', this.receive);
    window.addEventListener('online', flushDiagnostics);
    if (this.server) {
      window.addEventListener('focus', this.refreshWorkspace);
      this.workspaceRefreshTimer = window.setInterval(this.refreshWorkspace, 15000);
    }
    this.repository
      .load()
      .then((data) => {
        this.db = data;
        const linkedPost = /^#post-([0-9a-f-]{36})$/i.exec(location.hash)?.[1];
        const publication = linkedPost && data.posts.find((post) => post.id === linkedPost);
        if (publication) this.edit(publication);
        else this.restoreEditor();
        if (
          !this.server &&
          location.hash === '#transfer' &&
          window.opener &&
          confirm(this.t.transfer)
        ) {
          window.opener.postMessage(
            {
              type: 'workspace-transfer',
              workspace: {
                ...data,
                bindings: readDirectory(localStorage.getItem('social.yt.v1.channels')).map(
                  ({ id, alias, localId }) => ({ id, alias, localId }),
                ),
              },
            },
            'https://localhost:7282',
          );
          window.close();
        }
        this.saved.set(this.saveLabel);
        void flushDiagnostics();
      })
      .catch((e) => {
        if (e?.message !== '401') {
          reportDiagnostic('workspace.load', e);
          this.warning.set(true);
        }
      })
      .finally(() => this.ready.set(true));
  }
  get active() {
    return this.db.profiles.find((p) => p.id === this.db.active);
  }
  get profiles() {
    return this.db.profiles.filter((p) => !p.archived);
  }
  get owner() {
    return this.db.profiles.find((p) => p.id === this.post?.profile);
  }
  name(id: string) {
    return this.db.profiles.find((p) => p.id === id)?.name || this.t.noProfile;
  }
  get channels() {
    return this.owner?.channels.filter((c) => c.network === this.network && !c.archived) ?? [];
  }
  get publishingZone() {
    return this.owner?.timezone || this.zone;
  }
  get selected() {
    return networks.filter((n) => this.post?.plan.redes[n]);
  }
  targetFor(network: Network) {
    return this.post && destination(this.post, this.owner, network);
  }
  get target() {
    return this.post && this.network && destination(this.post, this.owner, this.network);
  }
  previewFor(network: Network) {
    const post = this.post!;
    const f = effective(post, this.owner, network);
    return content({ ...post.plan, redes: { [network]: f } }, network);
  }
  get days() {
    return dates(this.anchor, this.week);
  }
  formatDate(s: string) {
    if (!s || Number.isNaN(Date.parse(s))) return '';
    return new Date(s).toLocaleString(this.lang, { dateStyle: 'short', timeStyle: 'short' });
  }
  formatPublishingTime(value: string, zone: string) {
    if (!value || Number.isNaN(Date.parse(value + 'Z'))) return '';
    const wallTime = new Date(value + 'Z').toLocaleString(this.lang, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'UTC',
    });
    return wallTime + ' · ' + zone;
  }
  get today() {
    return localDay(new Date());
  }
  get monthLabel() {
    return this.anchor.toLocaleDateString(this.lang, { month: 'long', year: 'numeric' });
  }
  get searchResults() {
    const fold = (value: string) => normalized(value).normalize('NFD').replace(/\p{M}/gu, '');
    const terms = fold(this.workspaceQuery).split(/\s+/).filter(Boolean);
    if (!terms.length) return;

    const matches = (...fields: (string | undefined)[]) => {
      const text = fold(fields.join(' '));
      return terms.every((term) => text.includes(term));
    };
    const tabs: (typeof this.view)[] = this.tabs.filter(
      (tab) => !publicLocalMode || tab !== 'youtube',
    );
    if (this.server?.account) {
      tabs.push('sessions');
      if (this.server.admin) tabs.push('admin');
    }
    const posts = [];
    for (const post of this.db.posts) {
      const profile = this.db.profiles.find((item) => item.id === post.profile);
      for (const network of networks) {
        if (!post.plan.redes[network]) continue;
        const fields = effective(post, profile, network);
        const channel = destination(post, profile, network)?.name;
        const title = fields.titulo || post.files.video || this.t.draft;
        if (matches(title, fields.descricao, fields.hashtags, profile?.name, network, channel)) {
          posts.push({ post, network, title, profile: profile?.name, channel });
          break;
        }
      }
    }
    return {
      tabs: tabs.filter((tab) => matches(this.t[tab], tab)),
      profiles: this.profiles.filter((profile) =>
        matches(
          profile.name,
          ...profile.channels.filter((channel) => !channel.archived).map((channel) => channel.name),
        ),
      ),
      posts,
    };
  }
  get rows() {
    const result = [];
    for (const post of this.db.posts) {
      const p = this.db.profiles.find((x) => x.id === post.profile);
      if (this.filterProfile && this.filterProfile !== post.profile) continue;
      for (const n of networks) {
        if (!post.plan.redes[n] || (this.filter && this.filter !== n)) continue;
        const state = post.states[n] ?? 'draft';
        if (this.filterStage && this.filterStage !== state) continue;
        const f = effective(post, p, n);
        if (this.view === 'queue' && this.filterDate && f.data.slice(0, 10) !== this.filterDate)
          continue;
        const channel = destination(post, p, n);
        if (
          this.query &&
          !normalized([f.titulo, f.descricao, p?.name, n, channel?.name].join(' ')).includes(
            normalized(this.query),
          )
        )
          continue;
        result.push({ post, n, state, title: f.titulo, date: f.data, channel: channel?.name });
      }
    }
    return result;
  }
  get queueEntries() {
    const history = new Map<string, string | undefined>();
    for (const event of this.db.events) {
      const key = event.post + event.network;
      if (!history.has(key))
        history.set(key, event.url && publicationLink(event.network, event.url));
    }
    const zones = new Map(
      this.db.profiles.map((profile) => [profile.id, profile.timezone || this.zone]),
    );
    const entries = new Map<
      Post,
      ((typeof this.rows)[number] & { url?: string; zone: string })[]
    >();
    for (const row of this.rows) {
      const destination = {
        ...row,
        url: history.get(row.post.id + row.n),
        zone: zones.get(row.post.profile) || this.zone,
      };
      const destinations = entries.get(row.post);
      if (destinations) destinations.push(destination);
      else entries.set(row.post, [destination]);
    }
    return [...entries].map(([post, destinations]) => ({
      post,
      destinations,
      title: post.plan.titulo || destinations.find((row) => row.title)?.title || post.files.video,
    }));
  }
  get grouped() {
    const map = new Map<string, typeof this.rows>();
    for (const r of this.rows.sort((a, b) => a.date.localeCompare(b.date))) {
      if (!r.date) continue;
      const day = r.date.slice(0, 10);
      if (!map.has(day)) map.set(day, []);
      map.get(day)!.push(r);
    }
    return map;
  }
  historyPost = '';
  queueFocus = '';
  private queueRequest?: AbortController;
  private queueJobs: QueueJob[] = [];
  private readonly unavailableMedia = new Map<string, Set<Kind>>();
  readonly attentionLoading = signal(false);
  readonly attentionError = signal(false);
  get attentionItems() {
    return publicationAttention(
      this.db,
      this.queueJobs,
      this.unavailableMedia,
      this.zone,
      Date.now(),
    );
  }
  async refreshAttention() {
    if (!this.server?.account || this.closed) return;
    this.queueRequest?.abort();
    const request = new AbortController();
    this.queueRequest = request;
    this.attentionLoading.set(true);
    this.attentionError.set(false);
    try {
      const jobs = await readQueueJobs(request.signal);
      if (this.queueRequest === request) this.queueJobs = jobs;
    } catch {
      if (!request.signal.aborted) this.attentionError.set(true);
    } finally {
      if (this.queueRequest === request) {
        this.queueRequest = undefined;
        this.attentionLoading.set(false);
      }
    }
  }
  openAttention(item: (typeof this.attentionItems)[number]) {
    if (item.job) {
      this.queueFocus = item.job.id;
      this.go('youtube');
      return;
    }
    if (item.post && this.edit(item.post, item.network))
      this.showEditorSection(item.reason === 'attentionMedia' ? 'editorMedia' : 'editorPublish');
  }
  async openTimeline(post: Post) {
    this.go('history');
    if (this.view !== 'history') return;
    this.historyPost = post.id;
    this.query = this.filter = this.filterStage = this.filterDate = this.filterProfile = '';
    await this.refreshAttention();
  }
  get timelineTitle() {
    return (
      this.db.posts.find((post) => post.id === this.historyPost)?.plan.titulo ||
      this.db.events.find((event) => event.post === this.historyPost)?.title ||
      this.t.untitledPost
    );
  }
  copyTimeline(post: string) {
    return this.copy(publicationDiagnostic(post, this.db.events, this.queueJobs));
  }
  get history() {
    return this.db.events.filter(
      (e) =>
        (!this.historyPost || this.historyPost === e.post) &&
        (!this.filterDate || this.filterDate === localDay(new Date(e.at))) &&
        (!this.filterProfile || this.filterProfile === e.profile) &&
        (!this.filter || this.filter === e.network) &&
        (!this.filterStage || this.filterStage === e.stage) &&
        normalized(e.title + ' ' + e.target + ' ' + e.note).includes(normalized(this.query)),
    );
  }
  readonly exampleAI = JSON.stringify(
    {
      versao: 1,
      perfil: 'Projeto',
      descricao: '...',
      hashtags: ['#tema'],
      links: ['https://example.com/'],
      biblioteca: ['#tema'],
      modelos: [{ nome: 'Short', texto: '...' }],
      canais: [
        {
          rede: 'YouTube',
          canal: '@canal',
          descricao: '...',
          hashtags: ['#tema'],
          idioma: 'pt-BR',
          horario: '06:00',
          privacidade: 'public',
        },
      ],
    },
    null,
    2,
  );
  directCode = '';
  directState = signal<'off' | 'connecting' | 'on'>('off');
  private directToken = '';
  private directAbort?: AbortController;
  private requestDirect(path: string, token: string, signal?: AbortSignal) {
    return fetch('http://127.0.0.1:4284/' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      credentials: 'omit',
      redirect: 'error',
      signal,
    });
  }
  stopDirect() {
    this.directAbort?.abort();
    this.directState.set('off');
    if (this.directToken) void this.requestDirect('stop', this.directToken).catch(() => undefined);
    this.directToken = '';
  }
  async startDirect() {
    if (this.directState() !== 'off' || this.warning()) return;
    const controller = new AbortController();
    this.directAbort = controller;
    const signal = controller.signal;
    this.directState.set('connecting');
    this.message.set('');
    try {
      const pair = await this.requestDirect('pair', this.directCode, signal);
      this.directCode = '';
      if (!pair.ok) throw Error();
      const token = await pair.text();
      signal.throwIfAborted();
      if (!/^[a-f0-9]{64}$/.test(token)) throw Error();
      this.directToken = token;
      this.directState.set('on');
      while (!signal.aborted) {
        const res = await this.requestDirect('next', token, signal);
        if (res.status === 204) continue;
        if (!res.ok) throw Error();
        const { id, data } = await res.json();
        signal.throwIfAborted();
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error();
        let result = 'failed';
        try {
          if (this.warning()) throw Error();
          const r = prepareProfile(this.db, data);
          const i = this.db.profiles.findIndex((p) => p.id === r.profile.id);
          if (r.changes.length) {
            if (i < 0) this.db.profiles.push(r.profile);
            else this.db.profiles[i] = r.profile;
            if (!this.db.active) this.db.active = r.profile.id;
            if (this.editingChannel)
              this.editingChannel = this.active?.channels.find(
                (c) => c.id === this.editingChannel?.id,
              );
            this.customFor = undefined;
            this.review.set(undefined);
          }
          this.saved.set(this.t.saving);
          try {
            await this.repository.save(this.db);
          } catch {
            this.warning.set(true);
            throw Error();
          }
          this.saved.set(this.saveLabel);
          result = 'saved';
          this.message.set(this.saveLabel + ' · ' + r.profile.name);
        } catch {
          this.message.set(this.t.invalidAI);
        }
        const ack = await this.requestDirect(result + '/' + id, token, signal);
        if (!ack.ok || this.warning()) throw Error();
      }
    } catch {
      if (!signal.aborted) {
        this.stopDirect();
        this.message.set(this.t.connectionAI);
      }
    }
  }
  pairCode = '';
  receiving = signal(false);
  rawAI = signal('');
  review = signal<ReturnType<typeof prepareProfile> | undefined>(undefined);
  resetAI() {
    this.rawAI.set('');
    this.review.set(undefined);
    this.message.set('');
    this.pairCode = '';
  }
  async receiveAI() {
    this.receiving.set(true);
    try {
      const res = await fetch('http://127.0.0.1:4283/v1/profile', {
        headers: { 'X-Pairing-Code': this.pairCode },
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw Error();
      this.rawAI.set(await res.text());
      this.pairCode = '';
      this.previewAI();
    } catch {
      this.message.set(this.t.connectionAI);
    } finally {
      this.receiving.set(false);
    }
  }
  previewAI() {
    this.review.set(undefined);
    this.message.set('');
    try {
      if (this.rawAI().length > 65536) throw Error();
      const r = prepareProfile(this.db, JSON.parse(this.rawAI()));
      this.review.set(r);
      if (!r.changes.length) this.message.set(this.t.sameAI);
    } catch {
      this.message.set(this.t.invalidAI);
    }
  }
  applyAI() {
    const r = this.review();
    if (!r || this.warning()) return;
    const index = this.db.profiles.findIndex(
      (p) => normalized(p.name) === normalized(r.profile.name),
    );
    if (JSON.stringify(this.db.profiles[index]) !== r.previous) {
      this.previewAI();
      return;
    }
    if (index < 0) this.db.profiles.push(r.profile);
    else this.db.profiles[index] = r.profile;
    this.resetAI();
    this.switchProfile(r.profile.id);
    this.go('profiles');
  }
  readonly timezones = Intl.supportedValuesOf('timeZone');
  readonly queueWorkspace = async (channel: string, target: string) => {
    const bindings = (this.db.bindings ??= []);
    if (bindings.some((link) => link.localId === target && link.id !== channel))
      throw Error('channel binding');
    const existing = bindings.find((link) => link.id === channel);
    if (existing?.localId && existing.localId !== target) throw Error('channel binding');
    if (existing) existing.localId = target;
    else bindings.push({ id: channel, localId: target, alias: '' });
    if (this.warning()) throw Error('workspace conflict');
    await this.repository.save(this.db);
  };
  save() {
    this.message.set('');
    this.persistEditor();
    if (this.warning()) return;
    const savedPost = this.post && this.isListed(this.post) ? this.post.id : undefined;
    this.saved.set(this.t.saving);
    this.repository
      .save(this.db)
      .then(() => {
        if (savedPost) this.clearEditorDraft(savedPost);
        this.saved.set(this.saveLabel);
      })
      .catch((e) => {
        reportDiagnostic('workspace.save', e);
        this.warning.set(true);
      });
  }
  touch() {
    if (!this.post) return;
    this.post.updated = new Date().toISOString();
    if (this.isListed(this.post)) this.save();
    else this.persistEditor();
  }
  go(tab: typeof this.view) {
    if (publicLocalMode && tab === 'youtube') return;
    if (this.uploading && this.view === 'edit' && tab !== 'edit') {
      this.message.set(this.t.uploadInProgress);
      return;
    }
    this.workspaceQuery = '';
    if (tab !== 'youtube') this.queueFocus = '';
    if (tab !== 'history') this.historyPost = '';
    if (this.view === 'bridge' && tab !== 'bridge') this.review.set(undefined);
    this.message.set('');
    if (tab === 'edit' && !this.post) {
      this.newPost();
      return;
    }
    this.previewTemplate = undefined;
    if (tab === 'sessions' || tab === 'admin') void this.account(tab === 'admin');
    this.view = tab;
    if (tab === 'attention') void this.refreshAttention();
    this.persistEditor();
    void this.refreshWorkspace();
    if (tab === 'youtube' || location.hash === '#youtube')
      window.history.replaceState(
        window.history.state,
        '',
        location.pathname + location.search + (tab === 'youtube' ? '#youtube' : ''),
      );
    if (tab === 'edit' && this.post) for (const k of kinds) void this.restoreFile(this.post, k);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  switchProfile(id: string) {
    if (this.post && this.isListed(this.post) && this.post.profile !== id && this.view !== 'edit')
      this.post = undefined;
    this.customFor = undefined;
    this.db.active = id;
    this.editingChannel = undefined;
    this.tag = this.templateName = this.templateBody = this.channelName = '';
    this.save();
  }
  addProfile() {
    const name = this.profileName.trim();
    if (!name || this.db.profiles.some((p) => normalized(p.name) === normalized(name)))
      return this.message.set(this.t.unique);
    const p = createProfile(name);
    this.db.profiles.push(p);
    this.profileName = '';
    this.switchProfile(p.id);
  }
  rename(p: Profile) {
    const name = prompt(this.t.profile, p.name)?.trim();
    if (!name) return;
    if (this.db.profiles.some((x) => x !== p && normalized(x.name) === normalized(name)))
      return this.message.set(this.t.unique);
    p.name = name;
    this.save();
  }
  archive(p: Profile) {
    if (!p.archived && !confirm(this.t.archive + ' · ' + p.name + '?')) return;
    p.archived = !p.archived;
    this.switchProfile(p.archived ? (this.profiles[0]?.id ?? '') : p.id);
  }
  addChannel(p: Profile) {
    if (!this.networkEnabled(this.channelNetwork)) return;
    if (!this.channelNetwork) return;
    const name = this.channelName.trim();
    if (
      !name ||
      p.channels.some(
        (c) => c.network === this.channelNetwork && normalized(c.name) === normalized(name),
      )
    )
      return this.message.set(this.t.unique);
    const c = createChannel(this.channelNetwork, name);
    p.channels.push(c);
    this.customFor = undefined;
    this.editingChannel = c;
    this.channelName = '';
    this.save();
  }
  renameChannel(p: Profile, c: Channel) {
    const name = prompt(this.t.channel, c.name)?.trim();
    if (!name) return;
    if (
      p.channels.some(
        (x) => x !== c && x.network === c.network && normalized(x.name) === normalized(name),
      )
    )
      return this.message.set(this.t.unique);
    c.name = name;
    this.save();
  }
  addTag(p: Profile) {
    for (const part of this.tag.split(/[,\s]+/)) {
      const name = part.replace(/^#+/, '');
      if (name && !p.tags.includes('#' + name)) p.tags.push('#' + name);
    }
    this.tag = '';
    this.save();
  }
  addTemplate(p: Profile) {
    if (!this.templateName.trim() || !this.templateBody.trim()) return;
    p.templates.push({ name: this.templateName, body: this.templateBody });
    this.templateBody = this.templateName = '';
    this.save();
  }
  append(tag: string) {
    if (this.post) {
      this.post.plan.hashtags = [
        ...new Set((this.previewTags + ' ' + tag).trim().split(/\s+/)),
      ].join(' ');
      this.touch();
    }
  }
  get previewTags() {
    return this.post?.plan.hashtags || this.owner?.hashtags || '';
  }
  newPost(day = '') {
    const plan = blank();
    plan.redes = {};
    if (day) plan.data = day + 'T12:00';
    const post = createPost(plan, this.active);
    this.edit(post, undefined, { fresh: true });
  }
  private editorSnapshot(post: Post) {
    const { titulo, descricao, hashtags, data, redes } = post.plan;
    const destinations = networks.map((n) => {
      const fields = redes[n];
      return (
        fields && [
          fields.destino,
          ...keys.map((k) => fields[k]),
          fields.feitoParaCriancas,
          post.states[n],
        ]
      );
    });
    return JSON.stringify([
      post.profile,
      titulo.trim(),
      descricao.trim(),
      hashtags.trim(),
      data,
      destinations,
      kinds.map((k) => [post.files[k], post.plan.arquivos?.[fileKeys[k]]]),
    ]);
  }
  get editorDirty() {
    const post = this.post;
    return !!post && !this.isListed(post) && this.editorSnapshot(post) !== this.editorBaseline;
  }
  private get editorAccount() {
    return this.server ? this.server.account : 'local';
  }
  private clearEditorDraft(postId: string) {
    if (this.editorAccount) removeEditorDraft(this.editorAccount, postId);
  }
  private persistEditor() {
    const post = this.post;
    if (!post || !this.editorAccount || this.isListed(post)) return;
    if (!this.editorDirty) {
      this.clearEditorDraft(post.id);
      this.editorStored = true;
      return;
    }
    this.editorStored = writeEditorDraft(this.editorAccount, {
      post,
      baseline: this.editorBaseline,
      network: this.network,
      open: this.view === 'edit',
      section: this.editorSection,
    });
  }
  private restoreEditor() {
    if (!this.editorAccount) return;
    const draft = readEditorDraft(this.editorAccount);
    if (!draft) return;
    if (this.db.posts.some((post) => post.id === draft.post.id)) {
      this.clearEditorDraft(draft.post.id);
      return;
    }
    if (
      draft.post.profile &&
      !this.db.profiles.some((profile) => profile.id === draft.post.profile)
    ) {
      draft.post.profile = '';
      draft.post.states = {};
    }
    this.post = draft.post;
    this.editorBaseline = draft.baseline;
    this.network = draft.network ?? this.selected[0];
    this.editorSection = draft.section ?? 'editorContent';
    if (draft.open && this.view === 'queue' && location.hash !== '#transfer') this.go('edit');
  }
  edit(item: Post, n?: Network, { importInEditor = false, fresh = false } = {}) {
    if (this.post !== item) {
      if (this.pendingAttachmentPost && this.post?.id === this.pendingAttachmentPost) {
        this.message.set(this.t.finishAttachments);
        return false;
      }
      const confirmText = importInEditor ? this.t.replaceEditorFields : this.t.replaceEditor;
      if (this.uploading || (this.editorDirty && !confirm(confirmText))) return false;
      const previous = this.post && !this.isListed(this.post) ? this.post : undefined;
      if (previous) this.clearEditorDraft(previous.id);
      if (previous && importInEditor) {
        const oldUrls = this.files.get(previous.id) ?? {};
        const urls: Partial<Record<Kind, string>> = {};
        for (const k of kinds) {
          const key = fileKeys[k];
          if (item.plan.arquivos?.[key]) {
            if (oldUrls[k]) URL.revokeObjectURL(oldUrls[k]);
            if (previous.files[k] && !previous.plan.arquivos?.[key])
              this.remember(previous, k, null);
            continue;
          }
          item.files[k] = previous.files[k];
          const path = previous.plan.arquivos?.[key];
          if (path) (item.plan.arquivos ??= {})[key] = path;
          else if (previous.files[k]) {
            const key = this.fileKey(item, k);
            this.trackMedia(key, moveMediaRef(this.fileKey(previous, k), key));
          }
          if (oldUrls[k]) urls[k] = oldUrls[k];
        }
        this.files.set(item.id, urls);
        this.files.delete(previous.id);
      } else {
        if (previous) {
          this.release(previous.id);
          for (const k of kinds) {
            if (previous.files[k] && !previous.plan.arquivos?.[fileKeys[k]])
              this.remember(previous, k, null);
          }
        }
      }
      this.editorBaseline = fresh ? this.editorSnapshot(item) : '';
      if (!importInEditor) this.editorSection = 'editorContent';
    }
    this.prompts.set({});
    this.post = item;
    this.network = n ?? this.selected[0];
    this.resetStatus();
    this.go('edit');
    this.changeDetector.markForCheck();
    return true;
  }
  isListed(post: Post) {
    return this.db.posts.includes(post);
  }
  canKeep(post: Post) {
    return (
      Object.keys(post.plan.redes).length > 0 &&
      !!(
        post.files.video ||
        post.plan.titulo.trim() ||
        Object.values(post.plan.redes).some((fields) => fields.titulo?.trim())
      )
    );
  }
  keepPost(post: Post) {
    if (this.post !== post || !this.editorDirty || !this.canKeep(post) || this.warning()) return;
    this.db.posts.unshift(post);
    this.editorBaseline = '';
    this.touch();
  }
  resetStatus() {
    this.stage = '';
    this.previewTemplate = undefined;
    this.note = '';
    this.externalUrl = '';
    this.message.set('');
  }
  selectNetwork(network: Network) {
    this.network = network;
    this.resetStatus();
    this.persistEditor();
  }
  assign(id: string, picker?: HTMLSelectElement) {
    const post = this.post!;
    if (id === post.profile) return;
    if (Object.keys(post.states).length && !confirm(this.t.reset)) {
      if (picker) picker.value = post.profile;
      return;
    }
    post.profile = id;
    post.plan.perfil = id;
    post.states = {};
    for (const settings of Object.values(post.plan.redes)) delete settings.destino;
    if (this.isListed(post)) this.switchProfile(id);
    this.resetStatus();
    this.touch();
  }
  selectChannel(id: string) {
    const p = this.post;
    const network = this.network;
    if (!p || !network || !this.networkEnabled(network) || !p.plan.redes[network]) return;
    if (!id) delete p.plan.redes[network].destino;
    else p.plan.redes[network].destino = id;
    delete p.states[network];
    this.resetStatus();
    this.touch();
  }
  toggle(n: Network) {
    const p = this.post!;
    if (!p.plan.redes[n] && !this.networkEnabled(n)) return;
    if (p.plan.redes[n]) {
      if (
        (this.isListed(p) && this.selected.length === 1) ||
        !confirm(this.t.remove + ' · ' + n + '?')
      )
        return;
      delete p.plan.redes[n];
      delete p.states[n];
      if (n === this.network) this.network = this.selected[0];
    } else {
      const profile = this.db.profiles.find((item) => item.id === p.profile);
      const configured =
        n === 'YouTube' &&
        profile?.channels.some(
          (channel) =>
            channel.id === profile.youtubeDefault &&
            channel.network === 'YouTube' &&
            !channel.archived,
        );
      p.plan.redes[n] = configured ? { destino: profile?.youtubeDefault } : {};
      this.network = n;
    }
    this.resetStatus();
    this.touch();
  }
  override(k: (typeof keys)[number], v: string) {
    const fields = this.network && this.post?.plan.redes[this.network];
    if (!fields) return;
    if (v) fields[k] = v;
    else delete fields[k];
    this.touch();
  }
  updateStatus() {
    const post = this.post;
    const network = this.network;
    if (
      !post ||
      !network ||
      !this.networkEnabled(network) ||
      !this.stage ||
      this.warning() ||
      this.uploading
    )
      return;
    const url = ['sent', 'scheduled', 'published'].includes(this.stage)
      ? this.externalUrl.trim()
      : undefined;
    if (!record(this.db, post, network, this.stage, this.note, url))
      return this.message.set(this.t.invalidState);
    this.resetStatus();
    post.updated = new Date().toISOString();
    if (!this.isListed(post)) this.db.posts.unshift(post);
    this.save();
    this.message.set(this.t.recorded);
  }
  duplicate(p: Post) {
    const post = createPost(
      p.plan,
      this.db.profiles.find((x) => x.id === p.profile),
    );
    this.edit(post);
  }
  remove(p: Post) {
    if (this.pendingAttachmentPost === p.id) {
      this.message.set(this.t.finishAttachments);
      return;
    }
    if (this.uploading || (this.isListed(p) && this.warning())) return;
    const listed = this.isListed(p);
    if (
      listed
        ? !confirm(this.t.removePostConfirm)
        : this.editorDirty && !confirm(this.t.replaceEditor)
    )
      return;
    this.release(p.id);
    for (const k of kinds) this.remember(p, k, null);
    if (listed) this.db.posts = this.db.posts.filter((x) => x !== p);
    if (this.post === p) {
      this.clearEditorDraft(p.id);
      this.post = undefined;
      this.editorBaseline = '';
    }
    if (this.view === 'edit') this.go('queue');
    if (listed) this.save();
  }
  setDate(s: string) {
    if (s) this.anchor = new Date(s + 'T12:00');
  }
  move(delta: number) {
    const d = this.anchor;
    this.anchor = !delta
      ? new Date()
      : this.week
        ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * delta)
        : new Date(d.getFullYear(), d.getMonth() + delta, 1);
  }
  get urls() {
    return this.files.get(this.post?.id ?? '') ?? {};
  }
  release(id: string) {
    for (const url of Object.values(this.files.get(id) ?? {})) URL.revokeObjectURL(url);
    this.files.delete(id);
  }
  readonly prompts = signal<Partial<Record<Kind, Reference>>>({});
  readonly temporary = new Set<string>();
  private fileKey(p: Post, k: Kind) {
    return JSON.stringify([this.server?.account || 'local', p.id, k]);
  }
  private markMediaUnavailable(post: string, kind: Kind, missing: boolean) {
    const kinds = this.unavailableMedia.get(post) ?? new Set<Kind>();
    if (missing) kinds.add(kind);
    else kinds.delete(kind);
    if (kinds.size) this.unavailableMedia.set(post, kinds);
    else this.unavailableMedia.delete(post);
    this.changeDetector.markForCheck();
  }
  private remember(p: Post, k: Kind, ref: Reference | null) {
    this.markMediaUnavailable(p.id, k, false);
    const key = this.fileKey(p, k);
    this.temporary.delete(key);
    if (this.post === p) this.prompts.update((v) => ({ ...v, [k]: undefined }));
    if (!ref && p.files[k] && !p.plan.arquivos?.[fileKeys[k]]) this.temporary.add(key);
    this.trackMedia(key, mediaRef(key, ref));
  }
  private trackMedia(key: string, write: Promise<unknown>) {
    this.pendingMedia++;
    void write
      .catch(() => {
        this.temporary.add(key);
        this.prompts.update((v) => ({ ...v }));
      })
      .finally(() => this.pendingMedia--);
  }
  transient(p: Post, k: Kind) {
    return this.temporary.has(this.fileKey(p, k));
  }
  private closed = false;
  async restoreFile(p: Post, k: Kind, prompt?: Reference) {
    const name = p.files[k];
    if (!name || this.files.get(p.id)?.[k]) return;
    try {
      const path = p.plan.arquivos?.[fileKeys[k]];
      if (path) {
        if (!this.localMedia) {
          this.markMediaUnavailable(p.id, k, true);
          return;
        }
        const url = await linkLocalMedia(k, path);
        if (!this.closed && this.post === p && p.plan.arquivos?.[fileKeys[k]] === path) {
          if (url) this.files.set(p.id, { ...this.urls, [k]: url });
          this.markMediaUnavailable(p.id, k, !url);
        }
        return;
      }
      if (this.transient(p, k)) return;
      const ref = prompt ?? (await mediaRef(this.fileKey(p, k)));
      if (!ref || ref.name !== name) {
        if (!this.closed && this.post === p && p.files[k] === name && !this.urls[k])
          this.markMediaUnavailable(p.id, k, true);
        return;
      }
      const file = await recover(ref, !!prompt);
      if (this.closed || this.post !== p || p.files[k] !== name || this.urls[k]) return;
      if (file && file !== 'prompt') {
        this.files.set(p.id, { ...this.urls, [k]: URL.createObjectURL(file) });
      }
      this.markMediaUnavailable(p.id, k, !file || file === 'prompt');
      this.prompts.update((v) => ({ ...v, [k]: file === 'prompt' ? ref : undefined }));
    } catch {
      if (!this.closed && this.post === p && p.files[k] === name && !this.urls[k]) {
        this.markMediaUnavailable(p.id, k, true);
        this.prompts.update((v) => ({ ...v, [k]: undefined }));
      }
    }
  }
  async pickMedia(input: HTMLInputElement, kind?: Kind) {
    if (!canRemember) {
      input.click();
      return;
    }
    const post = this.post;
    try {
      const list = await chooseMedia(kind ? this.t[kind] : this.t.batch, kind);
      if (kind) {
        if (post && post === this.post && list.length) this.attach(kind, undefined, list[0]);
      } else await this.batch(input, list);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      input.click();
    }
  }
  attach(kind: Kind, input?: HTMLInputElement, picked?: { handle: LocalHandle; file: File }) {
    const p = this.post!,
      file = picked?.file ?? input?.files?.[0],
      urls = this.urls;
    if (input) input.value = '';
    if (input && !file) return;
    if (file && kind === 'srt' && !/\.srt$/i.test(file.name))
      return this.message.set(this.t.invalid);
    if (urls[kind]) URL.revokeObjectURL(urls[kind]!);
    if (file) urls[kind] = URL.createObjectURL(file);
    else delete urls[kind];
    this.files.set(p.id, urls);
    p.files[kind] = file?.name ?? '';
    if (p.plan.arquivos) delete p.plan.arquivos[fileKeys[kind]];
    this.remember(p, kind, file ? reference(picked?.handle, file) : null);
    this.touch();
  }
  async batch(input: HTMLInputElement, picked?: { handle: LocalHandle; file: File }[]) {
    const files = picked?.map((x) => x.file) ?? Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    const selectedProfile = this.active;
    const network = this.batchNetwork;
    try {
      const batches = groupFiles(files);
      if (!network && batches.some((group) => !group.plan)) {
        this.message.set(this.t.batchNetworkRequired);
        return;
      }
      const entries = await Promise.all(
        batches.map(async (group) => {
          if (group.plan && group.plan.size > 400000) throw Error();
          const plan = group.plan ? readPlan(await group.plan.text()) : blank();
          if (!group.plan && network) {
            plan.titulo = group.video.name.replace(/\.[^.]+$/, '');
            plan.redes = { [network]: {} };
          }
          return {
            group,
            post: createPost(
              plan,
              group.plan ? resolveProfile(this.db, plan.perfil) : selectedProfile,
            ),
          };
        }),
      );
      for (const { group, post } of entries) {
        const urls: Partial<Record<Kind, string>> = {};
        for (const k of kinds) {
          const file = group[k];
          if (file && !post.plan.arquivos?.[fileKeys[k]]) {
            post.files[k] = file.name;
            const handle = picked?.find((x) => x.file === file)?.handle;
            this.remember(post, k, reference(handle, file));
            urls[k] = URL.createObjectURL(file);
          }
        }
        this.files.set(post.id, urls);
      }
      this.db.posts.unshift(...entries.map((x) => x.post));
      this.filter = this.filterDate = this.filterProfile = this.query = this.filterStage = '';
    } catch {
      this.message.set(this.t.badBatch);
      return;
    }
    this.go('queue');
    this.save();
  }
  async importFiles(input?: HTMLInputElement) {
    const importInEditor = this.view === 'edit';
    const previous = this.post;
    const file = input?.files?.[0];
    if (input) input.value = '';
    if (input && !file) return;
    try {
      if (file && file.size > 400000) throw Error();
      const plan = readPlan(file ? await file.text() : this.yaml);
      if (importInEditor && (this.view !== 'edit' || this.post !== previous)) return;
      const post = createPost(plan, resolveProfile(this.db, plan.perfil));
      if (!this.edit(post, undefined, { importInEditor })) return;
      this.yaml = '';
      if (!post.profile) this.message.set(this.t.resolve);
    } catch (error) {
      this.message.set(
        error instanceof UnknownPlanField
          ? this.t.unknownImportField
              .replace('{fields}', () => error.expected.join(', '))
              .replace('{field}', () => error.field.slice(0, 80))
          : this.t.invalidImport,
      );
    }
  }
  download(name: string, value: string) {
    if (!value) return this.message.set(this.t.invalidState);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([value], {
        type: name.endsWith('ics') ? 'text/calendar' : 'text/plain;charset=UTF-8',
      }),
    );
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  exportRange() {
    const days = new Set(this.days.map((d) => localDay(d)));
    const entries = this.rows
      .filter((r) => days.has(r.date.slice(0, 10)))
      .map((r) => ({
        ...r.post.plan,
        redes: { [r.n]: { titulo: this.name(r.post.profile) + ' · ' + r.title, data: r.date } },
      }));
    this.download('calendar.ics', calendar(entries));
  }
  exportPost(ext: string) {
    const p = this.post!;
    const plan = structuredClone(p.plan);
    for (const n of this.selected) plan.redes[n] = effective(p, this.owner, n);
    this.download('post.' + ext, ext === 'ics' ? calendar(plan) : serialize(plan, ext === 'json'));
  }
  async copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.message.set(this.t.copied);
    } catch {
      this.message.set(this.t.invalid);
    }
  }
  exportBackup() {
    this.download('social-manager.json', JSON.stringify(this.db, null, 2));
  }
  async inspect(input: HTMLInputElement) {
    this.backup = undefined;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const data = restore(JSON.parse(await f.text()));
      this.backup = data;
      this.message.set(this.t.checked);
    } catch {
      this.message.set(this.t.invalid);
    }
  }
  get conflicts() {
    return this.backup?.profiles
      .filter((p) =>
        this.db.profiles.some((x) => x.id === p.id || normalized(x.name) === normalized(p.name)),
      )
      .map((p) => p.name)
      .join(', ');
  }
  async replace() {
    if (
      this.uploading ||
      this.pendingAttachmentPost ||
      !this.backup ||
      !confirm(this.server ? this.t.replaceServer : this.t.replace)
    )
      return;
    const data = this.backup;
    try {
      await this.repository.save(data);
      this.releaseFiles();
      if (this.post && !this.isListed(this.post)) {
        this.clearEditorDraft(this.post.id);
        for (const k of kinds) this.remember(this.post, k, null);
      }
      this.db = data;
      this.saved.set(this.saveLabel);
      this.post = undefined;
      this.editorBaseline = '';
      this.backup = undefined;
      this.editingChannel = undefined;
      this.warning.set(false);
      this.filter = this.filterDate = this.filterProfile = this.query = this.filterStage = '';
      this.go('queue');
      this.message.set(this.t.restored);
    } catch {
      this.warning.set(true);
    }
  }
  ngOnDestroy() {
    this.closed = true;
    this.queueRequest?.abort();
    window.removeEventListener('beforeunload', this.beforeLeave);
    window.removeEventListener('message', this.receive);
    window.removeEventListener('online', flushDiagnostics);
    window.removeEventListener('focus', this.refreshWorkspace);
    window.clearInterval(this.workspaceRefreshTimer);
    if (this.icon) {
      this.icon.type = 'image/svg+xml';
      this.icon.href = 'icons/favicon.svg';
    }
    this.stopDirect();
    this.releaseFiles();
  }
  private releaseFiles() {
    for (const id of this.files.keys()) this.release(id);
  }
}

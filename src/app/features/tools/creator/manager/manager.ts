import {
  canRemember,
  chooseMedia,
  mediaRef,
  recover,
  reference,
  type LocalHandle,
  type Reference,
} from './local-media';
import { Youtube } from './youtube';
import { readDirectory } from './youtube-directory';
import { prepareProfile } from './workspace';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  LucideCalendarDays,
  LucideBriefcaseBusiness,
  LucideClock3,
  LucideDownload,
  LucideListChecks,
  LucideLayers,
  LucideChartColumn,
  LucideBraces,
  LucideArrowRight,
  LucideSquarePen,
  LucideArrowUpRight,
} from '@lucide/angular';
import { LanguageService, type SupportedLanguage } from '../../../../shared/i18n/language.service';
import media from '../../../../shared/i18n/media-pages.json';
import images from '../../../../shared/i18n/image-pages.json';
import {
  blank,
  content,
  networks,
  keys,
  readPlan,
  serialize,
  calendar,
  type Network,
} from '../plan';
import {
  serverMode,
  ServerRepository,
  BrowserRepository,
  type WorkspaceRepository,
} from './storage';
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
    LucideDownload,
    LucideListChecks,
    LucideLayers,
    LucideChartColumn,
    LucideBraces,
    LucideArrowRight,
    LucideSquarePen,
    LucideArrowUpRight,
  ],
  templateUrl: './manager.html',
  styleUrls: ['./manager.scss', './calendar.scss', './preferences.scss'],
})
export class Manager implements OnDestroy {
  readonly i18n = inject(LanguageService);
  readonly lang = inject(ActivatedRoute).snapshot.data['language'] as SupportedLanguage;
  readonly t = words(this.lang);
  readonly server = serverMode ? new ServerRepository() : undefined;
  readonly repository: WorkspaceRepository = this.server ?? new BrowserRepository();
  readonly sessions = signal<{ id: string; current: boolean; agent: string; expires: string }[]>(
    [],
  );
  readonly usage = signal<{ key: string; calls: number; limit: number }[]>([]);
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
    if (this.server?.pending) {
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
  readonly keys = keys;
  readonly kinds = kinds;
  readonly stages = stages;
  readonly day = localDay;
  readonly tabs = [
    'queue',
    'edit',
    'profiles',
    'youtube',
    'library',
    'calendar',
    'history',
    'bridge',
    'backup',
  ] as const;
  view: 'sessions' | 'admin' | (typeof this.tabs)[number] = 'queue';
  db = empty();
  ready = signal(false);
  saved = signal('');
  warning = signal(false);
  message = signal('');
  post?: Post;
  network: Network = 'YouTube';
  channelNetwork: Network = 'YouTube';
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
  filterDate = '';
  query = '';
  filter = '';
  filterProfile = '';
  filterStage = '';
  anchor = new Date();
  week = false;
  backup?: Workspace;
  files = new Map<string, Partial<Record<Kind, string>>>();
  private icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  constructor() {
    if (this.icon) {
      this.icon.type = 'image/png';
      this.icon.href = 'icons/schizosync.png';
    }
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage('manager');
    if (location.hash === '#youtube') this.view = 'youtube';
    window.addEventListener('beforeunload', this.beforeLeave);
    window.addEventListener('message', this.receive);
    this.repository
      .load()
      .then((data) => {
        this.db = data;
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
      })
      .catch((e) => {
        if (e?.message !== '401') this.warning.set(true);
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
  get selected() {
    return networks.filter((n) => this.post?.plan.redes[n]);
  }
  get target() {
    return this.post && destination(this.post, this.owner, this.network);
  }
  get preview() {
    const post = this.post!;
    const f = effective(post, this.owner, this.network);
    return content({ ...post.plan, redes: { [this.network]: f } }, this.network);
  }
  get days() {
    return dates(this.anchor, this.week);
  }
  formatDate(s: string) {
    if (!s || Number.isNaN(Date.parse(s))) return '';
    return new Date(s).toLocaleString(this.lang, { dateStyle: 'short', timeStyle: 'short' });
  }
  get today() {
    return localDay(new Date());
  }
  get monthLabel() {
    return this.anchor.toLocaleDateString(this.lang, { month: 'long', year: 'numeric' });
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
  get history() {
    return this.db.events.filter(
      (e) =>
        (!this.filterDate || this.filterDate === localDay(new Date(e.at))) &&
        (!this.filterProfile || this.filterProfile === e.profile) &&
        (!this.filter || this.filter === e.network) &&
        (!this.filterStage || this.filterStage === e.stage) &&
        normalized(e.title + ' ' + e.target + ' ' + e.note).includes(normalized(this.query)),
    );
  }
  get pending() {
    return this.db.posts.filter((p) => Object.values(p.states).includes('failed')).length;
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
  save() {
    this.message.set('');
    if (this.warning()) return;
    this.saved.set(this.t.saving);
    this.repository
      .save(this.db)
      .then(() => this.saved.set(this.saveLabel))
      .catch(() => this.warning.set(true));
  }
  touch() {
    if (this.post) this.post.updated = new Date().toISOString();
    this.save();
  }
  go(tab: typeof this.view) {
    if (this.view === 'bridge' && tab !== 'bridge') this.review.set(undefined);
    this.message.set('');
    if (tab === 'edit' && !this.post) {
      const recent = this.db.posts.find((x) => x.profile === this.db.active);
      if (recent) this.edit(recent);
      else this.newPost();
      return;
    }
    this.previewTemplate = undefined;
    if (tab === 'sessions' || tab === 'admin') void this.account(tab === 'admin');
    this.view = tab;
    if (tab === 'youtube' || location.hash === '#youtube')
      window.history.replaceState(
        window.history.state,
        '',
        location.pathname + location.search + (tab === 'youtube' ? '#youtube' : ''),
      );
    if (tab === 'edit' && this.post && canRemember)
      for (const k of kinds) void this.restoreFile(this.post, k);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  switchProfile(id: string) {
    if (this.post && this.post.profile !== id && this.view !== 'edit') this.post = undefined;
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
    plan.redes = { YouTube: {} };
    if (day) plan.data = day + 'T12:00';
    const item = createPost(plan, this.active);
    this.db.posts.unshift(item);
    this.edit(item);
    this.touch();
  }
  edit(item: Post, n?: Network) {
    this.prompts.set({});
    this.post = item;
    this.network = n ?? this.selected[0];
    this.resetStatus();
    if (item.profile && !this.owner?.archived) this.switchProfile(item.profile);
    this.go('edit');
  }
  resetStatus() {
    this.stage = '';
    this.previewTemplate = undefined;
    this.note = '';
    this.message.set('');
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
    this.switchProfile(id);
    this.resetStatus();
    this.touch();
  }
  selectChannel(id: string) {
    const p = this.post!;
    if (!id) delete p.plan.redes[this.network]!.destino;
    else p.plan.redes[this.network]!.destino = id;
    delete p.states[this.network];
    this.resetStatus();
    this.touch();
  }
  toggle(n: Network) {
    const p = this.post!;
    if (p.plan.redes[n]) {
      if (this.selected.length === 1 || !confirm(this.t.remove + ' · ' + n + '?')) return;
      delete p.plan.redes[n];
      delete p.states[n];
      if (n === this.network) this.network = this.selected[0];
    } else {
      p.plan.redes[n] = {};
      this.network = n;
    }
    this.resetStatus();
    this.touch();
  }
  override(k: (typeof keys)[number], v: string) {
    const fields = this.post!.plan.redes[this.network]!;
    if (v) fields[k] = v;
    else delete fields[k];
    this.touch();
  }
  updateStatus() {
    if (!this.stage || this.stage === (this.post?.states[this.network] || 'draft')) return;
    if (!record(this.db, this.post!, this.network, this.stage, this.note))
      return this.message.set(this.t.invalidState);
    this.resetStatus();
    this.touch();
    this.message.set(this.t.recorded);
  }
  duplicate(p: Post) {
    const post = createPost(
      p.plan,
      this.db.profiles.find((x) => x.id === p.profile),
    );
    this.db.posts.unshift(post);
    this.edit(post);
    this.touch();
  }
  remove(p: Post) {
    if (!confirm(this.t.remove + ' · ' + (p.plan.titulo || this.t.draft) + '?')) return;
    this.release(p.id);
    for (const k of kinds) this.remember(p, k, null);
    this.db.posts = this.db.posts.filter((x) => x !== p);
    if (this.post === p) this.post = undefined;
    this.go('queue');
    this.save();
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
  readonly canRemember = canRemember;
  readonly prompts = signal<Partial<Record<Kind, Reference>>>({});
  readonly temporary = new Set<string>();
  private fileKey(p: Post, k: Kind) {
    return JSON.stringify([this.server?.account || 'local', p.id, k]);
  }
  private remember(p: Post, k: Kind, ref: Reference | null) {
    const key = this.fileKey(p, k);
    this.temporary.delete(key);
    if (this.post === p) this.prompts.update((v) => ({ ...v, [k]: undefined }));
    if (!canRemember) return;
    if (!ref && p.files[k]) this.temporary.add(key);
    void mediaRef(key, ref).catch(() => {
      this.temporary.add(key);
      this.prompts.update((v) => ({ ...v }));
    });
  }
  transient(p: Post, k: Kind) {
    return this.temporary.has(this.fileKey(p, k));
  }
  private closed = false;
  async restoreFile(p: Post, k: Kind, prompt?: Reference) {
    const name = p.files[k];
    if (!name || this.files.get(p.id)?.[k] || this.transient(p, k)) return;
    try {
      const ref = prompt ?? (await mediaRef(this.fileKey(p, k)));
      if (!ref || ref.name !== name) return;
      const file = await recover(ref, !!prompt);
      if (this.closed || this.post !== p || p.files[k] !== name || this.urls[k]) return;
      if (file && file !== 'prompt') {
        this.files.set(p.id, { ...this.urls, [k]: URL.createObjectURL(file) });
      }
      this.prompts.update((v) => ({ ...v, [k]: file === 'prompt' ? ref : undefined }));
    } catch {
      if (this.post === p) this.prompts.update((v) => ({ ...v, [k]: undefined }));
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
    this.remember(p, kind, picked ? reference(picked.handle, picked.file) : null);
    this.touch();
  }
  async batch(input: HTMLInputElement, picked?: { handle: LocalHandle; file: File }[]) {
    const files = picked?.map((x) => x.file) ?? Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    const selectedProfile = this.active;
    try {
      const batches = groupFiles(files);
      const entries = await Promise.all(
        batches.map(async (group) => {
          if (group.plan && group.plan.size > 400000) throw Error();
          const plan = group.plan ? readPlan(await group.plan.text()) : blank();
          if (!group.plan) {
            plan.titulo = group.video.name.replace(/\.[^.]+$/, '');
            plan.redes = { YouTube: {} };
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
          if (file) {
            post.files[k] = file.name;
            const handle = picked?.find((x) => x.file === file)?.handle;
            this.remember(post, k, handle ? reference(handle, file) : null);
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
    const files = Array.from(input?.files ?? []);
    if (input) input.value = '';
    try {
      const plans = input
        ? await Promise.all(
            files.map(async (f) => {
              if (f.size > 400000) throw Error();
              return readPlan(await f.text());
            }),
          )
        : [readPlan(this.yaml)];
      if (!plans.length) return;
      const posts = plans.map((plan) => createPost(plan, resolveProfile(this.db, plan.perfil)));
      this.db.posts.unshift(...posts);
      this.yaml = '';
      if (posts.length === 1) this.edit(posts[0]);
      else this.go('queue');
      this.save();
      if (posts.some((p) => !p.profile)) this.message.set(this.t.resolve);
    } catch {
      this.message.set(this.t.invalid);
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
    if (!this.backup || !confirm(this.server ? this.t.replaceServer : this.t.replace)) return;
    const data = this.backup;
    try {
      await this.repository.save(data);
      this.releaseFiles();
      this.db = data;
      this.saved.set(this.saveLabel);
      this.post = undefined;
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
    window.removeEventListener('beforeunload', this.beforeLeave);
    window.removeEventListener('message', this.receive);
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

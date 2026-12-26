import { Component, inject, signal, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import pages from '../../../shared/i18n/creator-pages.json';
import {
  blank,
  calendar,
  content,
  example,
  keys,
  networks,
  readPlan,
  serialize,
  type Network,
  type Fields,
} from './plan';

@Component({
  selector: 'app-publisher',
  templateUrl: './publisher.html',
  styleUrls: ['../devtools/devtools.scss', './publisher.scss'],
})
export class Publisher implements OnDestroy {
  readonly i18n = inject(LanguageService);
  readonly lang = inject(ActivatedRoute).snapshot.data['language'] as SupportedLanguage;
  readonly manager = pages.manager[this.lang];
  readonly info = pages.publisher[this.lang];
  readonly keys = keys;
  readonly networks = networks;
  readonly links = {
    YouTube: 'https://studio.youtube.com/',
    TikTok: 'https://www.tiktok.com/tiktokstudio/upload',
    Instagram: 'https://business.facebook.com/latest/home',
    Facebook: 'https://business.facebook.com/latest/home',
  };
  readonly labels = {
    titulo: this.t('Título', 'Title', 'Título'),
    descricao: this.t('Descrição', 'Description', 'Descripción'),
    hashtags: 'Hashtags',
    data: this.t('Data e hora local', 'Local date and time', 'Fecha y hora local'),
  };
  plan = blank();
  active: Network = 'YouTube';
  status = signal('');
  editor = '';
  video = '';
  cover = '';
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage('publisher');
  }
  t(pt: string, en: string, es: string) {
    return this.lang === 'en' ? en : this.lang === 'es' ? es : pt;
  }
  get preview() {
    return content(this.plan, this.active);
  }
  get selected() {
    return networks.filter((n) => this.plan.redes[n]);
  }
  toggle(n: Network) {
    if (this.plan.redes[n]) {
      if (this.selected.length === 1) return;
      if (
        Object.keys(this.plan.redes[n]!).length &&
        !confirm(
          this.t(
            'Remover ajustes desta rede?',
            'Remove these overrides?',
            '¿Quitar los ajustes de esta red?',
          ),
        )
      )
        return;
      delete this.plan.redes[n];
      if (this.active === n) this.active = this.selected[0];
    } else {
      this.plan.redes[n] = {};
      this.active = n;
    }
  }
  setOverride(key: keyof Fields, value: string) {
    const settings = this.plan.redes[this.active]!;
    if (value) settings[key] = value;
    else delete settings[key];
  }
  media(input: HTMLInputElement, kind: 'video' | 'cover') {
    const file = input.files?.[0];
    if (!file) return;
    URL.revokeObjectURL(this[kind]);
    this[kind] = URL.createObjectURL(file);
  }
  ngOnDestroy() {
    URL.revokeObjectURL(this.video);
    URL.revokeObjectURL(this.cover);
  }
  async open(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    try {
      if (file.size > 400000) throw Error();
      this.apply(await file.text());
    } catch {
      this.invalid();
    }
  }
  invalid() {
    this.status.set(
      this.t(
        'Confira o formato e os nomes dos campos no modelo. Use aspas em valores com # ou dois-pontos.',
        'Check the template fields and format. Quote values containing # or colons.',
        'Revisa los campos del modelo. Usa comillas para valores con # o dos puntos.',
      ),
    );
  }
  apply(text: string) {
    try {
      const parsed = readPlan(text);
      if (
        serialize(this.plan) !== serialize(blank()) &&
        !confirm(
          this.t(
            'Substituir os dados atuais?',
            'Replace current details?',
            '¿Reemplazar los datos actuales?',
          ),
        )
      )
        return;
      this.plan = parsed;
      this.active = this.selected[0];
      this.editor = '';
      this.status.set(this.t('Dados carregados.', 'Details loaded.', 'Datos cargados.'));
    } catch {
      this.invalid();
    }
  }
  template() {
    this.editor = serialize(example);
  }
  async copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.status.set(this.t('Copiado.', 'Copied.', 'Copiado.'));
    } catch {
      this.status.set(
        this.t(
          'Selecione e copie o texto.',
          'Select and copy the text.',
          'Selecciona y copia el texto.',
        ),
      );
    }
  }
  save(ext: 'yaml' | 'json' | 'ics') {
    const text = ext === 'ics' ? calendar(this.plan) : serialize(this.plan, ext === 'json');
    if (!text) {
      this.status.set(
        this.t('Informe data e hora.', 'Enter date and time.', 'Indica fecha y hora.'),
      );
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([text], { type: ext === 'ics' ? 'text/calendar' : 'text/plain;charset=utf-8' }),
    );
    a.download = 'post.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}

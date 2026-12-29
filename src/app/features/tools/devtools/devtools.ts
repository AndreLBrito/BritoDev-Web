import { AnalyticsService } from '../../../shared/analytics/analytics.service';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import pages from '../../../shared/i18n/dev-pages.json' with { type: 'json' };
import { base64, check, generate, formatJson, JsonSyntaxError } from './transform';
import copy from './copy.json';
@Component({
  selector: 'app-devtools',
  templateUrl: './devtools.html',
  styleUrl: './devtools.scss',
})
export class Devtools {
  readonly i18n = inject(LanguageService);
  private readonly analytics = inject(AnalyticsService);
  private data = inject(ActivatedRoute).snapshot.data;
  readonly lang = this.data['language'] as SupportedLanguage;
  readonly page = this.data['page'] as 'cep' | 'cpf' | 'cnpj' | 'base64' | 'json' | 'uuid';
  readonly info = pages[this.page][this.lang];
  readonly t = copy[this.lang];
  readonly lookup = pages.lookup[this.lang];
  readonly doc = this.page === 'cpf' || this.page === 'cnpj';
  readonly multiline = this.page === 'json' || this.page === 'base64';
  readonly results = signal('');
  readonly status = signal('');
  readonly failed = signal(false);
  text = '';
  count = 1;
  mask = true;
  alpha = false;
  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage(this.page);
  }
  reset() {
    this.results.set('');
    this.status.set('');
    this.failed.set(false);
  }
  run(other = false) {
    this.analytics.track('tool_use', { action: 'run' });
    this.reset();
    try {
      const p = this.page;
      let value = '';
      if (p === 'json') value = formatJson(this.text, other);
      else if (p === 'base64') value = base64(this.text, other);
      else if (p === 'uuid' || (other && p !== 'cep')) {
        if (!Number.isInteger(this.count) || this.count < 1 || this.count > 100) throw Error();
        value = Array.from({ length: this.count }, () =>
          p === 'uuid' ? crypto.randomUUID() : generate(p === 'cpf', this.alpha, this.mask),
        ).join('\n');
      } else {
        value = check(p, this.text, this.mask);
        if (this.doc) {
          this.status.set(this.t.valid);
          return;
        }
      }
      if (!value) throw Error();
      this.results.set(value);
    } catch (error) {
      this.failed.set(true);
      this.status.set(
        error instanceof JsonSyntaxError
          ? this.t.jsonError
              .replace('{line}', String(error.line))
              .replace('{column}', String(error.column))
          : this.t.error,
      );
    }
  }
  async copy() {
    try {
      await navigator.clipboard.writeText(this.results());
      this.status.set(this.t.copied);
    } catch {
      this.status.set(this.t.manual);
    }
  }
  download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([this.results()], { type: 'text/plain;charset=utf-8' }),
    );
    link.download = 'britodev-' + this.page + (this.page === 'json' ? '.json' : '.txt');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}

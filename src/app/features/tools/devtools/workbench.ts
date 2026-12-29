import { AnalyticsService } from '../../../shared/analytics/analytics.service';
import { Component, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import pages from '../../../shared/i18n/dev-pages.json' with { type: 'json' };
import ops from './operations.json';
import copy from './copy.json';
import { format, run } from './utilities';
import { columns, csv, print, rows, sql, Row } from './conversions';
import { key, lookup, mock, readKey, sample, states, valid } from './brazil';
import { check } from './transform';
const examples: Record<string, string> = {
  cep: '01001-000',
  address: 'Praça da Sé',
  ncm: '01012100',
  cnae: '6201501',
  unix: '1700000000',
  iso: '2026-01-01T12:00:00Z',
  cron: '0 9 * * 1-5',
  schedule: '09:30',
  base: '0xFF',
  fetch: 'curl https://example.com',
  net: 'curl https://example.com',
  json: 'id,name\n1,Ana',
  bulk: 'id,name\n1,Ana',
  duplicates: 'id,name\n1,Ana\n1,Ana',
  scs: 'CREATE TABLE items (id INT, name TEXT)',
  jsx: '<svg viewBox="0 0 20 20"/>',
  fromyaml: 'name: Ana',
  fromxml: '<item><id>1</id></item>',
  query: 'https://example.com/?id=1',
};
@Component({
  selector: 'app-workbench',
  imports: [NgTemplateOutlet],
  templateUrl: './workbench.html',
  styleUrls: ['./devtools.scss', './workbench.scss'],
})
export class Workbench {
  readonly i18n = inject(LanguageService);
  private readonly analytics = inject(AnalyticsService);
  private data = inject(ActivatedRoute).snapshot.data;
  lang = this.data['language'] as SupportedLanguage;
  page = this.data['page'] as keyof typeof ops;
  info = pages[this.page][this.lang];
  t = copy[this.lang];
  index = ['pt-BR', 'en', 'es'].indexOf(this.lang);
  tr(...v: string[]) {
    return v[this.index] ?? v[0];
  }
  options = Object.entries(ops[this.page]).map(([id, v]) => ({ id, label: this.tr(...v) }));
  op = this.page === 'fiscal' ? 'key' : this.options[0].id;
  states = states;
  uf = 'SP';
  input = '';
  x = '';
  y = '';
  count = 1;
  file?: File;
  output = signal('');
  message = signal('');
  busy = signal(false);
  error = false;
  list: Row[] = [];
  keys: string[] = [];
  root: unknown;
  fields = ['id', 'nome', 'cpf', 'email', 'uf', 'endereco'];
  selected = new Set(this.fields);
  kind = 'JSON';
  external = this.page === 'lookup' || this.page === 'tables';
  get example() {
    return (
      examples[this.op] ??
      (['data', 'code', 'db'].includes(this.page) &&
      !['params', 'columns', 'numbers', 'in'].includes(this.op)
        ? '{"id":1,"name":"Ana"}'
        : '')
    );
  }
  get batch() {
    return (
      this.page === 'mock' ||
      (this.page === 'docs' && !['ie', 'masks'].includes(this.op)) ||
      /^\d+$/.test(this.op)
    );
  }
  get param() {
    return (
      {
        path: 'JSONPath',
        regex: 'Regex /gu',
        address: this.tr('Cidade', 'City', 'Ciudad'),
        wrap: this.tr('Prefixo', 'Prefix', 'Prefijo'),
        replace: this.tr('Buscar', 'Find', 'Buscar'),
        phone: 'DDD',
        ...Object.fromEntries(
          ['create', 'insert', 'update', 'bulk'].map((k) => [
            k,
            this.tr('Tabela', 'Table', 'Tabla'),
          ]),
        ),
      } as Record<string, string>
    )[this.op];
  }
  get second() {
    return this.page === 'compare' && this.op !== 'duplicates';
  }
  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage(this.page);
    this.change();
  }
  change() {
    this.clear();
    if (this.external || this.page === 'docs' || this.page === 'fiscal') this.input = '';
    this.x =
      this.op === 'path'
        ? '$.id'
        : this.op === 'phone'
          ? '11'
          : this.op === 'address'
            ? 'São Paulo'
            : this.op === 'regex'
              ? '\\d+'
              : this.page === 'db'
                ? 'items'
                : '';
    this.y = this.op === 'update' ? 'id' : '';
    this.fields[2] = this.op === 'company' ? 'cnpj' : 'cpf';
    this.selected = new Set(this.fields);
  }
  clear() {
    this.output.set('');
    this.message.set('');
    this.error = false;
    this.list = [];
    this.root = undefined;
  }
  entries(value: unknown): [string, unknown][] {
    return value && typeof value === 'object' ? Object.entries(value) : [];
  }
  show(v: unknown) {
    return typeof v === 'string' ? v : print(v);
  }
  async execute(action = '') {
    if (this.busy()) return;
    this.analytics.track('tool_use', { action: 'run' });
    this.clear();
    this.busy.set(true);
    try {
      const op = this.op,
        s = this.input;
      if (this.batch && (!Number.isInteger(this.count) || this.count < 1 || this.count > 100))
        throw Error();
      const many = <T>(fn: (i: number) => T) =>
        Array.from({ length: this.count }, (_, i) => fn(i + 1));
      let result = '';
      if (this.external) {
        const data = await lookup(op, s, this.uf, this.x);
        if (Array.isArray(data) && !data.length) throw Error('api');
        result = print(data);
        this.list = rows(data);
      } else if (this.page === 'docs') {
        if (op === 'masks')
          result = s
            .trim()
            .split(/\r?\n/)
            .map((l) =>
              check(
                l.replace(/\D/g, '').length === 8 && !/[a-z]/i.test(l)
                  ? 'cep'
                  : l.replace(/\D/g, '').length === 11 && !/[a-z]/i.test(l)
                    ? 'cpf'
                    : 'cnpj',
                l.trim(),
                true,
              ),
            )
            .join('\n');
        else if (action === 'generate') result = many(() => sample(op, this.x)).join('\n');
        else {
          if (!(await valid(op, s.trim(), this.uf))) throw Error();
          this.message.set(this.t.valid);
          return;
        }
      } else if (this.page === 'mock') {
        if (!this.selected.size) throw Error();
        const a = many((i) =>
          Object.fromEntries(
            Object.entries(mock(op === 'person', this.uf, i)).filter(([k]) => this.selected.has(k)),
          ),
        );
        result =
          this.kind === 'CSV'
            ? csv(a)
            : this.kind === 'SQL'
              ? sql('insert', a, op, 'id')
              : this.kind === 'C#'
                ? a
                    .map(
                      (r) =>
                        'new { ' +
                        Object.entries(r)
                          .map(([k, v]) => k + ' = ' + JSON.stringify(v))
                          .join(', ') +
                        ' }',
                    )
                    .join(',\n')
                : print(a);
      } else if (op === 'key') result = print(readKey(s));
      else if (this.page === 'fiscal' && op !== 'invoice')
        result = many(() => key(op, this.uf)).join('\n');
      else if (this.page === 'files') {
        if (!this.file || this.file.size > 50 * 1024 * 1024) throw Error();
        if (op === 'image')
          result = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(this.file!);
          });
        else
          result = Array.from(
            new Uint8Array(
              await crypto.subtle.digest(
                op === 'hash' ? 'SHA-256' : 'SHA-512',
                await this.file.arrayBuffer(),
              ),
            ),
            (n) => n.toString(16).padStart(2, '0'),
          ).join('');
      } else
        result =
          this.page === 'format'
            ? await format(op, s, action === 'min')
            : await run(op, s, this.x, this.y);
      if (op === 'table') this.list = rows(JSON.parse(result));
      if (op === 'tree') this.root = JSON.parse(result);
      if (this.list.length) this.keys = columns(this.list);
      if (result) this.output.set(result);
      else this.message.set('∅');
    } catch (e) {
      this.error = true;
      this.message.set(
        this.external &&
          (e instanceof TypeError ||
            e instanceof DOMException ||
            (e instanceof Error && e.message === 'api'))
          ? this.tr(
              'Sem resultados ou serviço indisponível.',
              'No results or service unavailable.',
              'Sin resultados o servicio no disponible.',
            )
          : this.t.error,
      );
    } finally {
      this.busy.set(false);
    }
  }
  async copy() {
    try {
      await navigator.clipboard.writeText(this.output());
      this.message.set(this.t.copied);
    } catch {
      this.message.set(this.t.manual);
    }
  }
  download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([this.output()], { type: 'text/plain' }));
    a.download =
      this.op +
      '.' +
      (this.page === 'mock'
        ? this.kind === 'C#'
          ? 'cs'
          : this.kind.toLowerCase()
        : this.op === 'csv'
          ? 'csv'
          : this.external
            ? 'json'
            : 'txt');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

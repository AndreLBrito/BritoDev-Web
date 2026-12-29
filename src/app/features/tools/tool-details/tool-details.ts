import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { LanguageService } from '../../../shared/i18n/language.service';
import {
  contactHref,
  isToolPage,
  pagePath,
  relatedTools,
  serviceForTool,
  siteLabels,
  siteOrigin,
  sitePages,
} from '../../../shared/i18n/site-pages';

const copy = {
  'pt-BR': {
    title: 'Precisa de uma ferramenta assim dentro do seu sistema?',
    text: 'Desenvolvo APIs, automações e sistemas web sob medida em C#/.NET.',
  },
  en: {
    title: 'Need a tool like this in your system?',
    text: 'I build custom APIs, automations and web systems in C#/.NET.',
  },
  es: {
    title: '¿Necesitas una herramienta así en tu sistema?',
    text: 'Desarrollo API, automatizaciones y sistemas web a medida en C#/.NET.',
  },
};

interface Guide {
  steps: string[];
  example?: string;
  errors?: string[];
  faq: { question: string; answer: string }[];
}

@Component({
  selector: 'app-tool-details',
  templateUrl: './tool-details.html',
  styleUrl: './tool-details.scss',
})
export class ToolDetails {
  private readonly document = inject(DOCUMENT);
  private readonly guide = signal<Guide | null>(null);
  private readonly i18n = inject(LanguageService);
  protected readonly copy = computed(() => copy[this.i18n.language()]);
  protected readonly labels = computed(() => siteLabels[this.i18n.language()]);
  protected readonly page = computed(() => {
    const page = this.i18n.page();
    const lang = this.i18n.language();
    if (!isToolPage(page)) return null;
    const url = siteOrigin + pagePath(page, lang);
    const title = sitePages[page][lang].title;
    const service = sitePages[serviceForTool(page)][lang];
    return {
      guide: this.guide(),
      related: relatedTools(page).map((tool) => sitePages[tool][lang]),
      service,
      contact: contactHref(lang, page),
      url,
      linkedin: 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(url),
      whatsapp: 'https://wa.me/?text=' + encodeURIComponent(title + ' ' + url),
    };
  });
  protected readonly message = signal('');

  constructor() {
    effect((onCleanup) => {
      const page = this.i18n.page();
      const lang = this.i18n.language();
      const embedded = this.document.getElementById('tool-guide-data');
      this.guide.set(null);
      if (!isToolPage(page)) return;
      const content = embedded?.textContent;
      if (embedded?.dataset['page'] === page && embedded.dataset['lang'] === lang && content) {
        this.guide.set(JSON.parse(content) as Guide);
        return;
      }
      // Development and client-side navigation may have no document-specific data.
      let active = true;
      onCleanup(() => {
        active = false;
      });
      void import('../../../shared/i18n/tool-guides.json').then((module) => {
        if (active) this.guide.set(module.default[page][lang] as Guide);
      });
    });
  }

  protected async copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      this.message.set(this.labels().copied);
    } catch {
      this.message.set(this.labels().copyError);
    }
  }
}

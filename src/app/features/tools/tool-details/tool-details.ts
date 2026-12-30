import { Component, computed, inject } from '@angular/core';
import { LanguageService } from '../../../shared/i18n/language.service';
import guides from '../../../shared/i18n/tool-guides.json';

const copy = {
  'pt-BR': {
    how: 'Como usar',
    example: 'Exemplo',
    faq: 'Perguntas frequentes',
    title: 'Precisa de uma ferramenta assim dentro do seu sistema?',
    text: 'Desenvolvo APIs, automações e sistemas web sob medida em C#/.NET.',
    action: 'Falar sobre um projeto',
  },
  en: {
    how: 'How to use',
    example: 'Example',
    faq: 'Frequently asked questions',
    title: 'Need a tool like this in your system?',
    text: 'I build custom APIs, automations and web systems in C#/.NET.',
    action: 'Talk about a project',
  },
  es: {
    how: 'Cómo usar',
    example: 'Ejemplo',
    faq: 'Preguntas frecuentes',
    title: '¿Necesitas una herramienta así en tu sistema?',
    text: 'Desarrollo API, automatizaciones y sistemas web a medida en C#/.NET.',
    action: 'Hablar de un proyecto',
  },
};

interface Guide {
  steps: string;
  example?: string;
  faq: { question: string; answer: string }[];
}

@Component({
  selector: 'app-tool-details',
  templateUrl: './tool-details.html',
  styleUrl: './tool-details.scss',
})
export class ToolDetails {
  protected readonly i18n = inject(LanguageService);
  protected readonly copy = computed(() => copy[this.i18n.language()]);
  protected readonly guide = computed(() => {
    const page = this.i18n.page();
    return Object.hasOwn(guides, page)
      ? (guides[page as keyof typeof guides][this.i18n.language()] as Guide)
      : null;
  });
}

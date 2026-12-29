import { Component, computed, inject } from '@angular/core';
import { LucideArrowUpRight } from '@lucide/angular';
import { LanguageService } from '../../../../shared/i18n/language.service';
import tools from '../../../../shared/i18n/dev-pages.json' with { type: 'json' };

const copy = {
  'pt-BR': {
    title: 'Ferramentas gratuitas para desenvolvimento e dados do Brasil',
    description:
      'Experimente o tipo de conversão de dados, validação e automação que desenvolvo para APIs e sistemas web sob medida em C#/.NET.',
    catalog: 'Ver todas as ferramentas',
    code: 'JSON para C#',
  },
  en: {
    title: 'Free developer tools and Brazilian data tools',
    description:
      'Try the data conversion, validation and automation I build for custom C#/.NET APIs and web systems.',
    catalog: 'Browse all tools',
    code: 'JSON to C#',
  },
  es: {
    title: 'Herramientas gratuitas de desarrollo y datos de Brasil',
    description:
      'Prueba la conversión de datos, validación y automatización que desarrollo para API y sistemas web a medida en C#/.NET.',
    catalog: 'Ver todas las herramientas',
    code: 'JSON a C#',
  },
};

@Component({
  selector: 'app-tools-section',
  imports: [LucideArrowUpRight],
  templateUrl: './tools-section.html',
  styleUrl: './tools-section.scss',
})
export class ToolsSection {
  protected readonly i18n = inject(LanguageService);
  protected readonly copy = computed(() => copy[this.i18n.language()]);
  protected readonly featured = computed(() => {
    const lang = this.i18n.language();
    return [
      { ...tools.code[lang], label: copy[lang].code },
      tools.db[lang],
      tools.fiscal[lang],
      tools.mock[lang],
      tools.cpf[lang],
      tools.cnpj[lang],
    ];
  });
}

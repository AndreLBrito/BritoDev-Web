import { toolNavigation } from '../../shared/i18n/tool-navigation';
import { DOCUMENT } from '@angular/common';
import { Component, inject, signal, computed, ElementRef, viewChild } from '@angular/core';
import { LucideGlobe2, LucideMenu, LucideX } from '@lucide/angular';
import { LanguageService, SupportedLanguage } from '../../shared/i18n/language.service';

@Component({
  imports: [LucideGlobe2, LucideMenu, LucideX],
  host: {
    '(document:keydown.control.k)': 'search($event)',
    '(document:click)': 'dismiss($event)',
    '(document:focusin)': 'dismiss($event)',
    '(document:keydown.escape)': 'escape()',
  },
  selector: 'app-header',
  styleUrl: './header.scss',
  templateUrl: './header.html',
})
export class Header {
  private readonly document = inject(DOCUMENT);
  protected readonly i18n = inject(LanguageService);
  protected readonly isMenuOpen = signal(false);

  protected readonly tools = computed(() => toolNavigation(this.i18n.language()));
  readonly query = signal('');
  readonly category = signal('');
  readonly searchTerms = computed(() =>
    this.fold(this.query().trim()).split(/\s+/).filter(Boolean),
  );
  readonly emptySearch = computed(
    () =>
      ({
        'pt-BR': 'Nenhuma ferramenta encontrada',
        en: 'No tools found',
        es: 'No se encontraron herramientas',
      })[this.i18n.language()],
  );
  readonly groups = computed(() => {
    const t = this.tools(),
      terms = this.searchTerms();
    return [
      ...t.devGroups,
      { label: t.creators, items: [t.manager, t.publisher] },
      {
        label: t.media,
        items: [t.tele, ...t.mediaTools],
      },
      { label: t.images, items: [t.editor, ...t.actions] },
    ].map((g) => ({
      ...g,
      items: g.items.filter((tool) => {
        const keywords = 'keywords' in tool ? tool.keywords : '';
        const searchable = this.fold([tool.label, tool.description, keywords, g.label].join(' '));
        return terms.every((term) => searchable.includes(term));
      }),
    }));
  });
  readonly matchingGroups = computed(() => this.groups().filter((group) => group.items.length));
  private fold(s: string) {
    return s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }
  search(e: Event) {
    e.preventDefault();
    if (this.document.defaultView?.matchMedia('(max-width:66rem)').matches)
      this.isMenuOpen.set(true);
    this.expanded.set(true);
    setTimeout(() => this.group().nativeElement.querySelector('input')?.focus());
  }
  protected readonly expanded = signal(false);
  private readonly group = viewChild.required<ElementRef<HTMLElement>>('group');
  protected dismiss(event: Event) {
    if (this.expanded() && !this.group().nativeElement.contains(event.target as Node))
      this.expanded.set(false);
  }
  protected escape() {
    if (this.expanded()) {
      this.expanded.set(false);
      this.group().nativeElement.querySelector('button')?.focus();
    } else if (this.isMenuOpen()) {
      this.closeMenu();
      this.document.querySelector<HTMLButtonElement>('.menu-toggle')?.focus();
    }
  }
  protected toggleMenu(): void {
    this.isMenuOpen.update((isOpen) => !isOpen);
  }

  protected closeMenu(): void {
    this.expanded.set(false);
    this.isMenuOpen.set(false);
  }

  protected changeLanguage(event: Event): void {
    const language = (event.target as HTMLSelectElement).value as SupportedLanguage;
    this.i18n.setLanguage(language);
    this.document.location.assign(
      `${this.i18n.pathForLanguage(language)}${this.document.location.hash}`,
    );
  }
}

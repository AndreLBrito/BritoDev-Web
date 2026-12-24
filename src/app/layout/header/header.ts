import { toolNavigation } from '../../shared/i18n/tool-navigation';
import { DOCUMENT } from '@angular/common';
import { Component, inject, signal, computed, ElementRef, viewChild } from '@angular/core';
import { LucideGlobe2, LucideMenu, LucideX } from '@lucide/angular';
import { LanguageService, SupportedLanguage } from '../../shared/i18n/language.service';

@Component({
  imports: [LucideGlobe2, LucideMenu, LucideX],
  host: {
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

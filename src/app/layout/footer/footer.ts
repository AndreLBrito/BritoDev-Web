import { Component, inject, signal } from '@angular/core';
import { LucideArrowUpRight, LucideCode2 } from '@lucide/angular';
import { LanguageService } from '../../shared/i18n/language.service';

@Component({
  imports: [LucideArrowUpRight, LucideCode2],
  selector: 'app-footer',
  styleUrl: './footer.scss',
  templateUrl: './footer.html',
})
export class Footer {
  protected readonly i18n = inject(LanguageService);
  protected readonly email = 'contato@britodev.com.br';
  protected readonly copyState = signal<'footer.copied' | 'footer.copyError' | null>(null);
  protected async copyAddress() {
    try {
      await navigator.clipboard.writeText(this.email);
      this.copyState.set('footer.copied');
    } catch {
      this.copyState.set('footer.copyError');
    }
  }
  protected readonly currentYear = new Date().getFullYear();
}

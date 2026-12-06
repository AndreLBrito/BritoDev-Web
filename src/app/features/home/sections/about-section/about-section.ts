import { Component, inject } from '@angular/core';
import { LucideTerminal } from '@lucide/angular';
import { LanguageService } from '../../../../shared/i18n/language.service';

@Component({
  imports: [LucideTerminal],
  selector: 'app-about-section',
  styleUrl: './about-section.scss',
  templateUrl: './about-section.html',
})
export class AboutSection {
  protected readonly i18n = inject(LanguageService);
}

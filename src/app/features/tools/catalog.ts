import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  LucideCode2,
  LucideMapPin,
  LucideImage,
  LucideMic,
  LucideCalendarDays,
  LucideArrowUpRight,
} from '@lucide/angular';
import { LanguageService, SupportedLanguage } from '../../shared/i18n/language.service';
import { toolNavigation } from '../../shared/i18n/tool-navigation';
@Component({
  selector: 'app-catalog',
  imports: [
    LucideCode2,
    LucideMapPin,
    LucideImage,
    LucideMic,
    LucideCalendarDays,
    LucideArrowUpRight,
  ],
  templateUrl: './catalog.html',
  styleUrl: './catalog.scss',
})
export class Catalog {
  private lang = inject(ActivatedRoute).snapshot.data['language'] as SupportedLanguage;
  readonly tools = toolNavigation(this.lang);
  constructor() {
    const i18n = inject(LanguageService);
    i18n.setLanguage(this.lang);
    i18n.setPage('catalog');
  }
}

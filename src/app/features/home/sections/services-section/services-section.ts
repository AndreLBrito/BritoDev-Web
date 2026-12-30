import { Component, inject } from '@angular/core';
import {
  LucideBraces,
  LucideBuilding2,
  LucideCode2,
  LucideGlobe2,
  LucideMonitorSmartphone,
  LucideServer,
  LucideWorkflow,
  LucideWrench,
} from '@lucide/angular';
import { pagePath, servicePages, type ServicePage } from '../../../../shared/i18n/site-pages';
import { LanguageService } from '../../../../shared/i18n/language.service';

@Component({
  imports: [
    LucideBraces,
    LucideBuilding2,
    LucideCode2,
    LucideGlobe2,
    LucideMonitorSmartphone,
    LucideServer,
    LucideWorkflow,
    LucideWrench,
  ],
  selector: 'app-services-section',
  styleUrl: './services-section.scss',
  templateUrl: './services-section.html',
})
export class ServicesSection {
  protected readonly i18n = inject(LanguageService);
  protected serviceLink(page: ServicePage) {
    const lang = this.i18n.language();
    return { href: pagePath(page, lang), ...servicePages[page][lang] };
  }
}

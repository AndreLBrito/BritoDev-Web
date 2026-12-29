import { Component, inject } from '@angular/core';
import { LucideArrowUpRight, LucideGauge, LucideGitBranch, LucideLayers3 } from '@lucide/angular';
import {
  contactHref,
  pagePath,
  siteLabels,
  type ProjectPage,
} from '../../../../shared/i18n/site-pages';
import { LanguageService } from '../../../../shared/i18n/language.service';

@Component({
  imports: [LucideArrowUpRight, LucideGauge, LucideGitBranch, LucideLayers3],
  selector: 'app-projects-section',
  styleUrl: './projects-section.scss',
  templateUrl: './projects-section.html',
})
export class ProjectsSection {
  protected readonly i18n = inject(LanguageService);
  protected readonly siteLabels = siteLabels;
  protected casePath(page: ProjectPage) {
    return pagePath(page, this.i18n.language());
  }
  protected caseContact() {
    return contactHref(this.i18n.language(), 'home');
  }
}

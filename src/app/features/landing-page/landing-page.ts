import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { LanguageService } from '../../shared/i18n/language.service';
import {
  contactHref,
  isToolPage,
  pagePath,
  projectPages,
  serviceForTool,
  servicePages,
  siteLabels,
  sitePages,
  type ProjectPage,
  type ServicePage,
  type SupportedLanguage,
} from '../../shared/i18n/site-pages';
import projects from '../../shared/i18n/project-content.json';
import services from '../../shared/i18n/service-content.json';

@Component({
  selector: 'app-landing-page',
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.scss',
})
export class LandingPage {
  private readonly i18n = inject(LanguageService);
  private readonly route = inject(ActivatedRoute).snapshot;
  protected readonly page = this.route.data['page'] as ProjectPage | ServicePage;
  protected readonly lang = this.route.data['language'] as SupportedLanguage;
  protected readonly labels = siteLabels[this.lang];
  protected readonly info = sitePages[this.page][this.lang];
  protected readonly service = Object.hasOwn(servicePages, this.page)
    ? services[this.page as ServicePage][this.lang]
    : null;
  protected readonly project = Object.hasOwn(projectPages, this.page)
    ? projects[this.page as ProjectPage][this.lang]
    : null;
  protected readonly related = Object.keys(sitePages)
    .filter(isToolPage)
    .filter((tool) => serviceForTool(tool) === this.page)
    .slice(0, 6)
    .map((tool) => sitePages[tool][this.lang]);
  protected readonly serviceLink = this.project
    ? servicePages[this.project.service as ServicePage][this.lang]
    : null;
  protected readonly contact = contactHref(this.lang, this.page);
  protected readonly repository =
    this.page === 'taskflow'
      ? 'https://github.com/AndreLBrito/TaskFlow'
      : 'https://github.com/AndreLBrito/PriceWise-Web';

  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage(this.page);
  }

  protected servicePath() {
    return this.project ? pagePath(this.project.service as ServicePage, this.lang) : '';
  }
}

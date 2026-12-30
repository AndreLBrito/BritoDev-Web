import { Component, computed, inject } from '@angular/core';
import { LanguageService } from '../../shared/i18n/language.service';
import { breadcrumbs, siteLabels } from '../../shared/i18n/site-pages';

@Component({
  selector: 'app-breadcrumbs',
  template: `
    @if (items().length) {
      <nav class="container breadcrumbs" [attr.aria-label]="label()">
        <ol>
          @for (item of items(); track item.href) {
            <li>
              @if ($last) {
                <span aria-current="page">{{ item.label }}</span>
              } @else {
                <a [href]="item.href">{{ item.label }}</a>
              }
            </li>
          }
        </ol>
      </nav>
    }
  `,
})
export class Breadcrumbs {
  private readonly i18n = inject(LanguageService);
  protected readonly label = computed(() => siteLabels[this.i18n.language()].breadcrumbs);
  protected readonly items = computed(() => {
    const page = this.i18n.page();
    return page === 'notFound' ? [] : breadcrumbs(page, this.i18n.language());
  });
}

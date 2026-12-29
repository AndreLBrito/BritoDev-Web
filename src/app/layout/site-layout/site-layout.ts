import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToolDetails } from '../../features/tools/tool-details/tool-details';
import { LanguageService } from '../../shared/i18n/language.service';
import { BackToTop } from '../back-to-top/back-to-top';
import { Footer } from '../footer/footer';
import { Header } from '../header/header';

@Component({
  imports: [BackToTop, Footer, Header, RouterOutlet, ToolDetails],
  selector: 'app-site-layout',
  styleUrl: './site-layout.scss',
  templateUrl: './site-layout.html',
})
export class SiteLayout {
  protected readonly i18n = inject(LanguageService);
}

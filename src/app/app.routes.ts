import creator from './shared/i18n/creator-pages.json' with { type: 'json' };
import dev from './shared/i18n/dev-pages.json' with { type: 'json' };
import media from './shared/i18n/media-pages.json' with { type: 'json' };
import pages from './shared/i18n/image-pages.json' with { type: 'json' };
import { Routes } from '@angular/router';
import { projectPages, servicePages } from './shared/i18n/site-pages';

import tools from './shared/i18n/teleprompter.json' with { type: 'json' };
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/language-redirect/language-redirect').then(
        ({ LanguageRedirect }) => LanguageRedirect,
      ),
  },
  {
    path: 'pt-br',
    data: { language: 'pt-BR' },
    loadComponent: () => import('./features/home/home').then(({ Home }) => Home),
  },
  {
    path: 'es',
    data: { language: 'es' },
    loadComponent: () => import('./features/home/home').then(({ Home }) => Home),
  },
  {
    path: 'en',
    data: { language: 'en' },
    loadComponent: () => import('./features/home/home').then(({ Home }) => Home),
  },
  ...Object.entries(creator.manager).map(([language, { path }]) => ({
    path,
    data: { language, page: 'manager' },
    loadComponent: async () => {
      const [component] = await Promise.all([
        import('./features/tools/creator/manager/manager'),
        import('./features/tools/creator/manager/runtime').then((mode) => mode.detectServerMode()),
      ]);
      return component.Manager;
    },
  })),
  ...Object.entries(creator.publisher).map(([language, { path }]) => ({
    path,
    data: { language, page: 'publisher' },
    loadComponent: () => import('./features/tools/creator/publisher').then((m) => m.Publisher),
  })),
  ...Object.entries(dev).flatMap(([page, translations]) =>
    Object.entries(translations).map(([language, { path }]) => ({
      path,
      data: { language, page },
      loadComponent: () =>
        !['json', 'uuid', 'base64', 'cpf', 'cnpj', 'cep'].includes(page)
          ? import('./features/tools/devtools/workbench').then((m) => m.Workbench)
          : import('./features/tools/devtools/devtools').then((m) => m.Devtools),
    })),
  ),
  ...Object.entries(media).flatMap(([page, translations]) =>
    Object.entries(translations).map(([language, { path }]) => ({
      path,
      data: { language, page },
      loadComponent: () => import('./features/tools/media/studio').then((m) => m.Studio),
    })),
  ),
  ...Object.entries(pages).flatMap(([page, translations]) =>
    Object.entries(translations).map(([language, { path }]) => ({
      path,
      data: { language, page },
      loadComponent: () =>
        page === 'catalog'
          ? import('./features/tools/catalog').then((m) => m.Catalog)
          : import('./features/tools/image-editor/image-editor').then((m) => m.ImageEditor),
    })),
  ),
  ...Object.entries({ ...servicePages, ...projectPages }).flatMap(([page, translations]) =>
    Object.entries(translations).map(([language, { path }]) => ({
      path,
      data: { language, page },
      loadComponent: () =>
        import('./features/landing-page/landing-page').then((m) => m.LandingPage),
    })),
  ),
  ...Object.entries(tools).map(([language, { path }]) => ({
    path,
    data: { language },
    loadComponent: () =>
      import('./features/tools/teleprompter/teleprompter').then(({ Teleprompter }) => Teleprompter),
  })),
  {
    path: '**',
    loadComponent: () => import('./features/not-found/not-found').then(({ NotFound }) => NotFound),
  },
];

import creator from './creator-pages.json' with { type: 'json' };
import dev from './dev-pages.json' with { type: 'json' };
import homes from './home-pages.json' with { type: 'json' };
import images from './image-pages.json' with { type: 'json' };
import media from './media-pages.json' with { type: 'json' };
import projects from './project-pages.json' with { type: 'json' };
import services from './service-pages.json' with { type: 'json' };
import labels from './site-labels.json' with { type: 'json' };
import teleprompter from './teleprompter.json' with { type: 'json' };

export type SupportedLanguage = 'pt-BR' | 'en' | 'es';
export interface PageInfo {
  path: string;
  label: string;
  title: string;
  description: string;
}
export type ServicePage = keyof typeof services;
export type ProjectPage = keyof typeof projects;
export type ToolPage =
  Exclude<keyof typeof images, 'catalog'> | keyof typeof dev | keyof typeof media | 'teleprompter';
export type PublicPage =
  ToolPage | ServicePage | ProjectPage | keyof typeof creator | 'home' | 'catalog';

export const siteOrigin = 'https://britodev.com.br';
export const socialImage = siteOrigin + '/images/britodev-social.jpg';
export const locales = ['pt-BR', 'es', 'en'] as const;
export const siteLabels = labels;
export const servicePages = services;
export const projectPages = projects;

const teleprompterPage = Object.fromEntries(
  locales.map((lang) => [lang, { ...teleprompter[lang], label: 'Teleprompter' }]),
) as Record<SupportedLanguage, PageInfo>;

export const sitePages: Record<PublicPage, Record<SupportedLanguage, PageInfo>> = {
  home: homes,
  ...images,
  ...dev,
  ...media,
  ...creator,
  ...services,
  ...projects,
  teleprompter: teleprompterPage,
};

export function pagePath(page: PublicPage, language: SupportedLanguage): string {
  return '/' + sitePages[page][language].path + '/';
}

export function isToolPage(page: string): page is ToolPage {
  return (
    (Object.hasOwn(dev, page) ||
      Object.hasOwn(images, page) ||
      Object.hasOwn(media, page) ||
      page === 'teleprompter') &&
    page !== 'catalog'
  );
}

interface Breadcrumb {
  label: string;
  href: string;
}

export function breadcrumbs(page: PublicPage, lang: SupportedLanguage): Breadcrumb[] {
  if (page === 'home') return [];
  const items = [{ label: labels[lang].home, href: pagePath('home', lang) }];
  if (isToolPage(page)) items.push({ label: labels[lang].tools, href: pagePath('catalog', lang) });
  else if (Object.hasOwn(services, page))
    items.push({ label: labels[lang].services, href: pagePath('home', lang) + '#services' });
  else if (Object.hasOwn(projects, page))
    items.push({ label: labels[lang].projects, href: pagePath('home', lang) + '#projects' });
  items.push({ label: sitePages[page][lang].label, href: pagePath(page, lang) });
  return items;
}

export const publicPaths = new Map(
  Object.values(sitePages).flatMap((translations) =>
    locales.map((lang) => ['/' + translations[lang].path + '/', lang] as const),
  ),
);

export function knownPath(path: string | null): string | undefined {
  if (!path) return;
  const normalized = path.endsWith('/') ? path : path + '/';
  return publicPaths.has(normalized) ? normalized : undefined;
}

export function contactHref(lang: SupportedLanguage, source: PublicPage): string {
  const home = pagePath('home', lang);
  return source === 'home'
    ? home + '#contact-form'
    : home + '?from=' + encodeURIComponent(pagePath(source, lang)) + '#contact-form';
}

const toolGroups: ToolPage[][] = [
  [
    'json',
    'data',
    'code',
    'db',
    'format',
    'compare',
    'base64',
    'uuid',
    'codec',
    'files',
    'time',
    'text',
  ],
  ['cpf', 'cnpj', 'cep', 'lookup', 'docs', 'mock', 'fiscal', 'tables'],
  [
    'teleprompter',
    'screen',
    'record',
    'audio',
    'trimAudio',
    'silence',
    'convertAudio',
    'video',
    'trimVideo',
    'convertVideo',
    'extract',
    'gif',
    'subtitles',
  ],
  ['editor', 'compress', 'convert', 'resize', 'crop', 'rotate'],
];
const adjacentTool: ToolPage[] = ['fiscal', 'json', 'editor', 'gif'];

export function relatedTools(page: ToolPage): ToolPage[] {
  const groupIndex = toolGroups.findIndex((group) => group.includes(page));
  const group = toolGroups[groupIndex];
  const position = group.indexOf(page);
  return [
    group[(position + 1) % group.length],
    group[(position + 2) % group.length],
    adjacentTool[groupIndex],
  ];
}

export function serviceForTool(page: ToolPage): ServicePage {
  if (page === 'fiscal' || page === 'tables') return 'fiscalIntegration';
  if (page === 'compare' || page === 'format') return 'dotnetMaintenance';
  if (toolGroups[1].includes(page) || page === 'text' || page === 'time') return 'automation';
  return toolGroups[0].includes(page) ? 'integration' : 'customWeb';
}

import creator from '../src/app/shared/i18n/creator-pages.json' with { type: 'json' };
import dev from '../src/app/shared/i18n/dev-pages.json' with { type: 'json' };
import media from '../src/app/shared/i18n/media-pages.json' with { type: 'json' };
import pages from '../src/app/shared/i18n/image-pages.json' with { type: 'json' };
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import tools from '../src/app/shared/i18n/teleprompter.json' with { type: 'json' };
const outputDirectory = path.resolve('dist/britodev-web/browser');
const sourceHtml = await readFile(path.join(outputDirectory, 'index.html'), 'utf8');
const origin = 'https://britodev.com.br';

const locales = [
  {
    directory: 'pt-br',
    lang: 'pt-BR',
    heading: 'Sistemas, APIs e integrações sob medida para sua operação',
    ogLocale: 'pt_BR',
    title: 'BritoDev | Desenvolvimento de software e integrações',
    description:
      'Desenvolvimento de sites, sistemas, APIs, automações e integrações com experiência em C#/.NET, Delphi e Lazarus.',
    socialDescription:
      'Desenvolvimento de software para empresas, profissionais, software houses e agências.',
    imageAlt: 'André Brito, desenvolvedor de software e fundador da BritoDev',
    organizationDescription: 'Desenvolvimento de sites, sistemas, APIs, automações e integrações.',
    jobTitle: 'Desenvolvedor de software',
    integrations: 'Integrações',
  },
  {
    directory: 'es',
    lang: 'es',
    heading: 'Sistemas, API e integraciones a medida para tu operación',
    ogLocale: 'es_ES',
    title: 'BritoDev | Desarrollo de software e integraciones',
    description:
      'Desarrollo de sitios, sistemas, API, automatizaciones e integraciones con experiencia en C#/.NET, Delphi y Lazarus.',
    socialDescription:
      'Desarrollo de software para empresas, profesionales, empresas de software y agencias.',
    imageAlt: 'André Brito, desarrollador de software y fundador de BritoDev',
    organizationDescription:
      'Desarrollo de sitios, sistemas, API, automatizaciones e integraciones.',
    jobTitle: 'Desarrollador de software',
    integrations: 'Integraciones',
  },
  {
    directory: 'en',
    lang: 'en',
    heading: 'Custom systems, APIs, and integrations',
    ogLocale: 'en_US',
    title: 'BritoDev | Software development and integrations',
    description:
      'Websites, systems, APIs, automations, and integrations backed by experience in C#/.NET, Delphi, and Lazarus.',
    socialDescription:
      'Software development for companies, professionals, software firms, and agencies.',
    imageAlt: 'André Brito, software developer and founder of BritoDev',
    organizationDescription: 'Websites, systems, APIs, automations, and integrations.',
    jobTitle: 'Software developer',
    integrations: 'Integrations',
  },
];

for (const home of locales) {
  await generate(home);
  for (const translations of [
    tools,
    ...Object.values(pages),
    ...Object.values(media),
    ...Object.values(dev),
    ...Object.values(creator),
  ]) {
    const tool = translations[home.lang];
    await generate(
      {
        ...home,
        ...tool,
        title: tool.title ?? tool.label + ' | BritoDev',
        heading: translations === tools ? 'Teleprompter' : tool.label,
        directory: tool.path,
        socialDescription: tool.description,
      },
      translations,
    );
  }
}
async function generate(locale, tools) {
  const url = `${origin}/${locale.directory}/`;
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: 'BritoDev',
        url: `${origin}/`,
        description: locale.organizationDescription,
        email: 'contato@britodev.com.br',
        founder: { '@id': `${origin}/#andre-brito` },
        sameAs: ['https://github.com/AndreLBrito', 'https://www.linkedin.com/in/andrel-brito'],
      },
      {
        '@type': 'Person',
        '@id': `${origin}/#andre-brito`,
        name: 'André Brito',
        jobTitle: locale.jobTitle,
        url,
        image: `${origin}/images/andre-brito-studio.jpg`,
        email: 'contato@britodev.com.br',
        worksFor: { '@id': `${origin}/#organization` },
        knowsAbout: ['C#', '.NET', 'Angular', 'Delphi', 'Lazarus', 'APIs', locale.integrations],
        sameAs: ['https://github.com/AndreLBrito', 'https://www.linkedin.com/in/andrel-brito'],
      },
      {
        '@type': 'ProfessionalService',
        '@id': `${origin}/#service`,
        name: 'BritoDev',
        url,
        image: `${origin}/images/britodev-social.jpg`,
        email: 'contato@britodev.com.br',
        areaServed: 'Brasil',
        provider: { '@id': `${origin}/#andre-brito` },
        serviceType: ['Websites', 'APIs', 'Integrations', 'Software maintenance'],
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: locale.title,
        description: locale.description,
        inLanguage: locale.lang,
        about: { '@id': `${origin}/#organization` },
      },
    ],
  };

  let html = sourceHtml
    .replace(/<html lang="[^"]+"([^>]*)>/i, `<html lang="${locale.lang}"$1>`)
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(locale.title)}</title>`)
    .replace(
      '<app-root></app-root>',
      () =>
        `<div class="container localized-intro"><h1>${escapeHtml(locale.heading)}</h1><p>${escapeHtml(locale.description)}</p></div><app-root></app-root>`,
    )
    .replace(/(<link rel="canonical" href=")[^"]*("\s*\/?>)/i, `$1${url}$2`);

  if (locale.title.startsWith('SchizoSync'))
    html = html.replace(
      'type="image/svg+xml" href="icons/favicon.svg"',
      'type="image/png" href="icons/schizosync.png"',
    );
  html = replaceMeta(html, 'name', 'description', locale.description);
  html = replaceMeta(html, 'property', 'og:locale', locale.ogLocale);
  html = replaceMeta(html, 'property', 'og:url', url);
  html = replaceMeta(html, 'property', 'og:title', locale.title);
  html = replaceMeta(html, 'property', 'og:description', locale.socialDescription);
  html = replaceMeta(html, 'property', 'og:image:alt', locale.imageAlt);
  html = replaceMeta(html, 'name', 'twitter:title', locale.title);
  html = replaceMeta(html, 'name', 'twitter:description', locale.socialDescription);
  html = replaceMeta(html, 'name', 'twitter:image:alt', locale.imageAlt);
  html = html.replace(
    /<script id="structured-data" type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="structured-data" type="application/ld+json">${JSON.stringify(structuredData)}</script>`,
  );

  if (tools) {
    html = html.replace(/<link rel="preload" as="image"[^>]*>/g, '');
    html = html.replace(
      /(hreflang="([^"]+)" href=")[^"]+"/g,
      (_, prefix, lang) => prefix + origin + '/' + (tools[lang] ?? tools['pt-BR']).path + '/"',
    );
  }
  const localeDirectory = path.join(outputDirectory, locale.directory);
  await mkdir(localeDirectory, { recursive: true });
  await writeFile(path.join(localeDirectory, 'index.html'), html, 'utf8');
}

function replaceMeta(html, attribute, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(
    `(<meta\\s+${attribute}="${escapedKey}"\\s+content=")[^"]*("\\s*\\/?>)`,
    'i',
  );
  return html.replace(expression, (_, prefix, suffix) => prefix + escapeHtml(content) + suffix);
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

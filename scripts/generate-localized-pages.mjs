import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import guides from '../src/app/shared/i18n/tool-guides.json' with { type: 'json' };
import serviceContent from '../src/app/shared/i18n/service-content.json' with { type: 'json' };
import projectContent from '../src/app/shared/i18n/project-content.json' with { type: 'json' };
import {
  breadcrumbs,
  contactHref,
  isToolPage,
  locales,
  pagePath,
  projectPages,
  relatedTools,
  serviceForTool,
  servicePages,
  siteLabels,
  siteOrigin,
  sitePages,
  socialImage,
} from '../src/app/shared/i18n/site-pages.ts';

const output = path.resolve('dist/britodev-web/browser');
const source = (await readFile(path.join(output, 'index.html'), 'utf8')).replace(
  /<main id="site-language-entry"[\s\S]*?<\/main>/i,
  '',
);
const sitemap = [];
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
const itemList = (items, ordered = false) => {
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((item) => `<li>${escape(item)}</li>`).join('')}</${tag}>`;
};
const link = (label, href) => `<a href="${escape(href)}">${escape(label)}</a>`;
const pretty = (title, body) => `<section><h2>${escape(title)}</h2>${body}</section>`;
const paragraph = (copy) => `<p>${escape(copy)}</p>`;
const faqHtml = (title, entries) =>
  pretty(
    title,
    entries
      .map(({ question, answer }) => `<h3>${escape(question)}</h3>${paragraph(answer)}`)
      .join(''),
  );
const groupLinks = (pages, lang) =>
  `<ul>${pages.map((id) => `<li>${link(sitePages[id][lang].label, pagePath(id, lang))}</li>`).join('')}</ul>`;
const canonical = (page, lang) => siteOrigin + pagePath(page, lang);

function staticContent(page, lang) {
  const labels = siteLabels[lang];
  const info = sitePages[page][lang];
  const trail = breadcrumbs(page, lang);
  const nav = trail.length
    ? `<nav class="breadcrumbs" aria-label="${escape(labels.breadcrumbs)}"><ol>${trail.map(({ label, href }, index) => `<li>${index === trail.length - 1 ? `<span aria-current="page">${escape(label)}</span>` : link(label, href)}</li>`).join('')}</ol></nav>`
    : '';
  const heading = `<h1>${escape(info.label)}</h1>${paragraph(info.description)}`;
  let content = '';
  if (isToolPage(page)) {
    const guide = guides[page][lang];
    content =
      pretty(labels.how, itemList(guide.steps, true)) +
      (guide.example
        ? pretty(labels.example, `<pre><code>${escape(guide.example)}</code></pre>`)
        : '') +
      (guide.errors?.length ? pretty(labels.errors, itemList(guide.errors)) : '') +
      faqHtml(labels.faq, guide.faq) +
      pretty(labels.related, groupLinks(relatedTools(page), lang)) +
      pretty(labels.service, groupLinks([serviceForTool(page)], lang));
  } else if (Object.hasOwn(serviceContent, page)) {
    const item = serviceContent[page][lang];
    const linked = Object.keys(guides)
      .filter((tool) => serviceForTool(tool) === page)
      .slice(0, 6);
    content =
      pretty(labels.problem, paragraph(item.problem)) +
      pretty(labels.signal, itemList(item.signals)) +
      pretty(labels.approach, itemList(item.approach, true)) +
      pretty(labels.deliverables, itemList(item.deliverables)) +
      faqHtml(labels.faq, item.faq) +
      (linked.length ? pretty(labels.related, groupLinks(linked, lang)) : '');
  } else if (Object.hasOwn(projectContent, page)) {
    const item = projectContent[page][lang];
    content =
      ['problem', 'solution', 'decisions', 'delivery']
        .map((key) => pretty(labels[key], paragraph(item[key])))
        .join('') +
      (item.results.length ? pretty(labels.results, itemList(item.results)) : '') +
      pretty(labels.service, groupLinks([item.service], lang));
  } else if (page === 'manager' || page === 'publisher') {
    content = pretty(labels.tools, groupLinks(['catalog'], lang));
  } else if (page === 'catalog') {
    content = pretty(labels.tools, groupLinks(Object.keys(guides), lang));
  } else {
    content =
      pretty(labels.services, groupLinks(Object.keys(servicePages), lang)) +
      pretty(labels.projects, groupLinks(Object.keys(projectPages), lang)) +
      pretty(labels.tools, groupLinks(['catalog'], lang));
  }
  if (page !== 'catalog' && page !== 'home')
    content += `<p>${link(labels.contact, contactHref(lang, page))}</p>`;
  const guideData = isToolPage(page)
    ? `<script type="application/json" id="tool-guide-data" data-page="${page}" data-lang="${lang}">${JSON.stringify(guides[page][lang]).replaceAll('<', '\\u003c')}</script>`
    : '';
  return `<main class="container localized-intro">${nav}${heading}${content}</main>` + guideData;
}

function schema(page, lang) {
  const info = sitePages[page][lang];
  const url = canonical(page, lang);
  const trail = breadcrumbs(page, lang);
  const graph = [
    {
      '@type': 'WebPage',
      '@id': url + '#webpage',
      name: info.label,
      description: info.description,
      url,
      inLanguage: lang,
      ...(trail.length ? { breadcrumb: { '@id': url + '#breadcrumbs' } } : {}),
    },
  ];
  if (page === 'home')
    graph.push({
      '@type': 'ProfessionalService',
      '@id': siteOrigin + '/#service',
      name: 'BritoDev',
      url,
      description: info.description,
      areaServed: { '@type': 'Country', name: 'Brasil' },
      serviceType: Object.values(servicePages).map((translations) => translations[lang].label),
    });
  if (isToolPage(page))
    graph.push({
      '@type': 'WebApplication',
      '@id': url + '#application',
      name: info.label,
      url,
      description: info.description,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web browser',
      isAccessibleForFree: true,
      inLanguage: lang,
    });
  const faq = guides[page]?.[lang]?.faq ?? serviceContent[page]?.[lang]?.faq;
  if (faq?.length)
    graph.push({
      '@type': 'FAQPage',
      '@id': url + '#faq',
      inLanguage: lang,
      mainEntity: faq.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    });
  if (trail.length)
    graph.push({
      '@type': 'BreadcrumbList',
      '@id': url + '#breadcrumbs',
      itemListElement: trail.map(({ label, href }, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: label,
        item: siteOrigin + href,
      })),
    });
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll(
    '<',
    '\\u003c',
  );
}

function replaceMeta(html, keyType, key, value) {
  const pattern = new RegExp(`(<meta ${keyType}="${key}" content=")[^"]*(")`, 'i');
  if (!pattern.test(html)) throw new Error('Meta tag missing: ' + key);
  return html.replace(pattern, (_, start, end) => start + escape(value) + end);
}

for (const [page, translations] of Object.entries(sitePages)) {
  const alternate = [
    ...locales.map((lang) => [lang, canonical(page, lang)]),
    ['x-default', page === 'home' ? siteOrigin + '/' : canonical(page, 'pt-BR')],
  ];
  for (const lang of locales) {
    const info = translations[lang];
    const url = canonical(page, lang);
    let html = source
      .replace(/<html lang="[^"]+"/i, `<html lang="${lang}"`)
      .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escape(info.title)}</title>`)
      .replace(/(<link rel="canonical" href=")[^"]*(")/i, (_, start, end) => start + url + end)
      .replace(
        /(hreflang="([^"]+)" href=")[^"]+"/g,
        (_, start, language) => start + alternate.find(([key]) => key === language)[1] + '"',
      )
      .replace('<app-root></app-root>', () => staticContent(page, lang) + '<app-root></app-root>')
      .replace(
        /(<script id="structured-data" type="application\/ld\+json">)[\s\S]*?(<\/script>)/i,
        (_, start, end) => start + schema(page, lang) + end,
      );
    const locale = { 'pt-BR': 'pt_BR', es: 'es_ES', en: 'en_US' }[lang];
    for (const [kind, key, value] of [
      ['name', 'description', info.description],
      [
        'name',
        'robots',
        'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      ],
      ['property', 'og:title', info.title],
      ['property', 'og:description', info.description],
      ['property', 'og:url', url],
      ['property', 'og:locale', locale],
      ['property', 'og:image', socialImage],
      ['property', 'og:image:alt', 'BritoDev'],
      ['name', 'twitter:title', info.title],
      ['name', 'twitter:description', info.description],
      ['name', 'twitter:image', socialImage],
      ['name', 'twitter:image:alt', 'BritoDev'],
    ])
      html = replaceMeta(html, kind, key, value);
    if (page !== 'home') html = html.replace(/<link rel="preload" as="image"[^>]*>/g, '');
    if (!html.includes('class="container localized-intro"'))
      throw new Error('Missing static content: ' + url);
    const destination = path.join(output, info.path);
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, 'index.html'), html);
    sitemap.push(
      `  <url>\n    <loc>${escape(url)}</loc>\n` +
        alternate
          .map(
            ([language, href]) =>
              `    <xhtml:link rel="alternate" hreflang="${language}" href="${escape(href)}" />\n`,
          )
          .join('') +
        '  </url>',
    );
  }
}

await writeFile(
  path.join(output, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    sitemap.join('\n') +
    '\n</urlset>\n',
);
const fallback = source
  .replace(/<link rel="preload" as="image"[^>]*>/g, '')
  .replace(
    '<app-root></app-root>',
    `<main id="site-language-entry" class="container localized-intro"><h1>BritoDev</h1><ul>${locales.map((lang) => `<li>${link({ 'pt-BR': 'Português', en: 'English', es: 'Español' }[lang], pagePath('home', lang))}</li>`).join('')}</ul></main><app-root></app-root>`,
  );
await writeFile(
  path.join(output, 'index.html'),
  replaceMeta(fallback, 'name', 'robots', 'noindex, follow'),
);

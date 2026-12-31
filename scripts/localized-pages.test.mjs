import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DomUtils, parseDocument } from 'htmlparser2';
import guideData from '../src/app/shared/i18n/tool-guides.json' with { type: 'json' };
import {
  breadcrumbs,
  isToolPage,
  locales,
  pagePath,
  serviceForTool,
  siteLabels,
  siteOrigin,
  sitePages,
} from '../src/app/shared/i18n/site-pages.ts';

const folder = 'dist/britodev-web/browser';
const lookup = (doc, name, predicate = () => true) =>
  DomUtils.findOne((node) => node.name === name && predicate(node.attribs), doc.children);
const meta = (doc, attribute, value) =>
  lookup(doc, 'meta', (a) => a[attribute] === value)?.attribs.content;
const unique = (values) => new Set(values).size === values.length;

test('sitemap, metadados, HTML inicial, breadcrumbs e schemas em todos os idiomas', async () => {
  const sitemap = parseDocument(await readFile(join(folder, 'sitemap.xml'), 'utf8'), {
    xmlMode: true,
  });
  const sitemapUrls = new Map(
    DomUtils.getElementsByTagName('url', sitemap.children).map((entry) => [
      DomUtils.textContent(DomUtils.getElementsByTagName('loc', entry.children)[0]),
      Object.fromEntries(
        DomUtils.getElementsByTagName('xhtml:link', entry.children).map(({ attribs }) => [
          attribs.hreflang,
          attribs.href,
        ]),
      ),
    ]),
  );
  const sawTitles = [];
  const sawDescriptions = [];
  const publicRoutes = Object.keys(sitePages);
  assert.equal(publicRoutes.filter(isToolPage).length, 39);
  assert.equal(sitemapUrls.size, publicRoutes.length * locales.length);
  for (const [page, translations] of Object.entries(sitePages)) {
    for (const lang of locales) {
      const data = translations[lang];
      const url = siteOrigin + pagePath(page, lang);
      assert.equal(url, siteOrigin + '/' + data.path);
      assert.ok(sitemapUrls.has(url), url);
      const html = await readFile(join(folder, data.path, 'index.html'), 'utf8');
      const doc = parseDocument(html);
      const title = DomUtils.textContent(lookup(doc, 'title'));
      const main = lookup(doc, 'main');
      const canon = lookup(doc, 'link', (a) => a.rel === 'canonical');
      assert.ok(main, url);
      assert.equal(DomUtils.textContent(lookup(doc, 'h1')), data.label, url);
      assert.equal(title, data.title, url);
      assert.equal(meta(doc, 'name', 'description'), data.description, url);
      assert.equal(canon.attribs.href, url);
      assert.equal(meta(doc, 'property', 'og:url'), url);
      assert.equal(meta(doc, 'property', 'og:title'), title);
      assert.equal(meta(doc, 'name', 'twitter:description'), data.description);
      assert.match(meta(doc, 'property', 'og:image'), /britodev-social\.jpg$/);
      assert.equal(meta(doc, 'name', 'twitter:card'), 'summary_large_image');
      assert.match(meta(doc, 'name', 'robots'), /^index, follow/);
      const alternateUrls = sitemapUrls.get(url);
      assert.deepEqual(Object.keys(alternateUrls).sort(), [...locales, 'x-default'].sort());
      for (const [code, href] of Object.entries(alternateUrls)) {
        const tag = lookup(doc, 'link', (a) => a.hreflang === code);
        const expected = siteOrigin + pagePath(page, code === 'x-default' ? 'pt-BR' : code);
        assert.equal(href, expected);
        assert.ok(sitemapUrls.has(href), href);
        assert.equal(tag.attribs.href, href);
      }
      for (const link of DomUtils.getElementsByTagName('a', [main])) {
        const href = new URL(link.attribs.href, url);
        if (href.origin === siteOrigin) {
          assert.ok(sitemapUrls.has(href.origin + href.pathname), link.attribs.href);
        }
      }
      sawTitles.push(title);
      sawDescriptions.push(data.description);
      const graph = JSON.parse(
        DomUtils.textContent(lookup(doc, 'script', (a) => a.id === 'structured-data')),
      )['@graph'];
      const trail = graph.find((node) => node['@type'] === 'BreadcrumbList');
      if (page === 'home') {
        assert.ok(
          graph.some(
            (node) => node['@type'] === 'ProfessionalService' && node.serviceType.length === 5,
          ),
          url,
        );
      } else {
        const expected = breadcrumbs(page, lang);
        assert.deepEqual(
          trail.itemListElement.map((item) => item.name),
          expected.map((item) => item.label),
        );
        assert.ok(
          lookup(doc, 'nav', (a) => a['aria-label'] === siteLabels[lang].breadcrumbs),
          url,
        );
      }
      if (isToolPage(page)) {
        assert.ok(
          graph.some((node) => node['@type'] === 'WebApplication' && node.isAccessibleForFree),
        );
        const faq = graph.find((node) => node['@type'] === 'FAQPage');
        assert.equal(faq.mainEntity.length, guideData[page][lang].faq.length);
        const text = DomUtils.textContent(main);
        for (const entry of faq.mainEntity) {
          assert.ok(text.includes(entry.name) && text.includes(entry.acceptedAnswer.text), url);
        }
        assert.ok(text.includes(guideData[page][lang].steps[0]), url);
        assert.ok(
          lookup(doc, 'a', (a) => a.href === pagePath(serviceForTool(page), lang)),
          url,
        );
        assert.ok(
          lookup(doc, 'a', (a) => a.href?.endsWith('#contact-form')),
          url,
        );
      }
    }
  }
  assert.ok(unique(sawTitles));
  assert.ok(unique(sawDescriptions));
  const root = await readFile(join(folder, 'index.html'), 'utf8');
  assert.equal(meta(parseDocument(root), 'name', 'robots'), 'noindex, follow');
});

test('guias prioritários têm passos, exemplo e orientação para corrigir erros', () => {
  for (const tool of ['cpf', 'cnpj', 'fiscal', 'mock', 'code', 'db', 'json', 'data']) {
    for (const lang of locales) {
      const guide = guideData[tool][lang];
      assert.ok(
        guide.steps.length >= 3 && guide.example && guide.errors.length && guide.faq.length >= 2,
      );
    }
  }
});

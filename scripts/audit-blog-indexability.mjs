import { homeBuyingQuestions, homeServicePaths, homeServices } from '../src/content/homeServices.js';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { blogArticles, blogCategories, coreBlogArticles } from '../src/content/blogArticles.js';
import { getArticleLocales, getBlogArticlesForLocale } from '../src/content/localizedBlogArticles.js';
import { searchConsoleArticleRevisions } from '../src/content/searchConsoleArticleRevisions.js';
import { getBlogListingRoutes } from '../src/utils/blogListing.js';
import { createHomeSchema } from '../src/utils/homePageSeo.js';
import { createServiceSchema } from '../src/utils/servicePageSeo.js';
import { blogIndexArticles } from '../src/content/blogIndexArticles.generated.js';
import { blogArchiveArticles, blogArchiveCategories } from '../src/content/blogArchiveArticles.generated.js';
import { corporateOverrides } from '../src/content/corporateOverrides.js';
import { founderProfile, getFounderCopy } from '../src/content/founderProfile.js';
import { heroImpactOverrides } from '../src/content/heroImpactOverrides.js';
import { referenceArticles } from '../src/content/referenceArticles.js';
import { customerIntentArticles } from '../src/content/customerIntentArticles.js';
import { searchConsoleExpansionArticles } from '../src/content/searchConsoleExpansionArticles.js';
import { buyerGuides } from '../src/content/buyerGuides/index.js';
import { buyerGuideLinksByService } from '../src/content/buyerGuideLinks.generated.js';
import { splitArticleIntro } from '../src/utils/articleEmphasis.js';

const expandedParentSlugs = new Set(searchConsoleExpansionArticles
  .map(({ primaryGuide }) => primaryGuide.href.match(/^\/blog\/(.+)$/)?.[1])
  .filter(Boolean));
const buyerGuideSlugs = new Set(buyerGuides.map(({ slug }) => slug));

// These collections have no reliable original publication record. Their known
// revision date must not be repurposed as a publication date by the factory.
const unknownPublicationSlugs = new Set([...referenceArticles, ...customerIntentArticles].map(({ slug }) => slug));
for (const article of blogArticles.filter(({ slug }) => unknownPublicationSlugs.has(slug))) {
  assert.equal(article.date, null, `Synthetic publication date returned: ${article.slug}`);
}

assert.deepEqual(blogIndexArticles.pt.map(({ slug }) => slug), coreBlogArticles.map(({ slug }) => slug), 'Browser and prerender must retain the same editorial order');
assert.deepEqual(blogArchiveCategories, blogCategories, 'Archive categories must match the source catalog');
for (const locale of ['pt', 'en', 'es']) {
  const articles = getBlogArticlesForLocale(locale);
  assert.deepEqual(
    blogArchiveArticles[locale].map(({ slug, title, category }) => [slug, title, category]),
    articles.map(({ slug, title, category }) => [slug, title, category]),
    `Archive routes and listing order must match the source catalog for ${locale}`,
  );
}
assert.deepEqual(getBlogListingRoutes(blogIndexArticles.pt).map(({ schema }) => schema), getBlogListingRoutes(coreBlogArticles).map(({ schema }) => schema), 'Listing schemas and article destinations must not change when JavaScript loads');

const root = resolve('dist');
const origin = 'https://www.tironitech.com';
const read = (path) => readFile(resolve(root, path), 'utf8');
const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const escapeHtml = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
const sitemap = await read('sitemap.xml');
const sitemapUrls = new Set();
assert(/<urlset[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemap), 'Root sitemap must list every URL directly');
assert(sitemap.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'), 'Root sitemap must include the image extension when pages expose images');
assert(!sitemap.includes('<sitemapindex'), 'Root sitemap must not delegate URLs to child sitemaps');
assert(!sitemap.includes('<priority>') && !sitemap.includes('<changefreq>'), 'Ignored sitemap hints found in root sitemap');
// Match page <loc> only — image:loc uses a different tag name.
const sitemapLocations = locations(sitemap);
const sitemapEntries = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>(?:<image:image>[\s\S]*?<\/image:image>)*<\/url>/g)];
assert(sitemapLocations.length > 0, 'Root sitemap is empty');
assert(sitemapLocations.length <= 50_000, 'Root sitemap exceeds 50,000 URLs');
assert(Buffer.byteLength(sitemap) <= 52_428_800, 'Root sitemap exceeds 50 MB');
assert.equal(sitemapEntries.length, sitemapLocations.length, 'Every sitemap URL must expose its last modification date');
for (const location of sitemapLocations) {
  assert.equal(new URL(location).origin, origin, `Foreign sitemap URL: ${location}`);
  assert(!sitemapUrls.has(location), `Duplicate sitemap URL: ${location}`);
  sitemapUrls.add(location);
}
assert(sitemap.includes('<image:image>'), 'Image sitemap extension must annotate pages with primary images');
assert(!sitemapUrls.has(`${origin}/en/blog`) || getBlogArticlesForLocale('en').length > 0, 'English blog index must not appear in the sitemap without published EN articles');
assert(!sitemapUrls.has(`${origin}/es/blog`) || getBlogArticlesForLocale('es').length > 0, 'Spanish blog index must not appear in the sitemap without published ES articles');
const sitemapDates = new Map(sitemapEntries.map(([, url, date]) => [url, date]));
for (const [url, date] of sitemapDates) {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)), `Invalid lastmod: ${url}`);
  assert(date <= new Date().toISOString().slice(0, 10), `Future lastmod: ${url}`);
  assert(!new URL(url).search && !new URL(url).hash, `Noncanonical sitemap parameters: ${url}`);
}
const htmlFiles = (await readdir(root, { recursive: true })).filter((file) => file.endsWith('.html'));
let checkedCanonicalPages = 0;
for (const file of htmlFiles) {
  const html = await read(file);
  if (/<meta name="robots" content="[^"]*\bnoindex\b/i.test(html)) continue;
  const path = file.replaceAll('\\', '/').replace(/(?:^|\/)index\.html$|\.html$/g, '');
  const url = new URL(`/${path}`, origin).href;
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
  assert(canonical, `Missing canonical in generated page: ${file}`);
  if (canonical !== url) continue;
  assert(sitemapUrls.has(url), `Indexable page missing from sitemap: ${url}`);
  checkedCanonicalPages += 1;
}
let checked = 0;
for (const locale of ['pt', 'en', 'es']) {
  const published = blogArticles.filter((article) => getArticleLocales(article).includes(locale));
  if (!published.length) continue;
  const prefix = locale === 'pt' ? '' : `${locale}/`;
  const archive = await read(`${prefix}blog/${locale === 'pt' ? 'arquivo' : 'archive'}/index.html`);
  for (const article of blogArticles) {
    const path = `${prefix}blog/${article.slug}`;
    const url = `${origin}/${path}`;
    if (!getArticleLocales(article).includes(locale)) {
      assert(!sitemapUrls.has(url), `Unpublished translation in sitemap: ${url}`);
      continue;
    }
    assert(sitemapUrls.has(url), `Missing from sitemap: ${url}`);
    assert(archive.includes(`href="/${path}"`), `Missing archive link: ${url}`);
    const html = await read(`${path}/index.html`);
    assert.equal(sitemapDates.get(url), article.updated, `Outdated sitemap lastmod: ${url}`);
    if (locale === 'pt' && article.primaryGuide) {
      assert(sitemapUrls.has(`${origin}${article.primaryGuide.href}`), `Unknown commercial destination: ${url}`);
      assert(html.includes(`href="${article.primaryGuide.href}"`), `Missing contextual service link: ${url}`);
    }
    const payload = JSON.parse(await read(`article-data/${locale}/${article.slug}.json`));
    assert.equal(payload.locale, locale, `Wrong article payload locale: ${url}`);
    assert.equal(payload.article.slug, article.slug, `Wrong article payload: ${url}`);
    assert.equal(payload.article.date, article.date, `Publication record changed in payload: ${url}`);
    const expectedRelatedLimit = locale === 'pt' && expandedParentSlugs.has(article.slug) ? 10 : 3;
    assert(Array.isArray(payload.related) && payload.related.length <= expectedRelatedLimit, `Invalid related articles payload: ${url}`);
    const embeddedPayload = html.match(/<script id="tt-article-data" type="application\/json">([\s\S]*?)<\/script>/);
    assert(embeddedPayload, `Missing embedded article payload: ${url}`);
    assert.equal(JSON.parse(embeddedPayload[1]).article.slug, article.slug, `Wrong embedded article payload: ${url}`);
    assert(!/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html), `Unexpected noindex: ${url}`);
    assert(html.includes('<meta name="robots" content="index, follow'), `Missing index rule: ${url}`);
    assert(html.includes(`<link rel="canonical" href="${url}">`), `Incorrect canonical: ${url}`);
    if (buyerGuideSlugs.has(article.slug)) {
      const [, emphasis] = splitArticleIntro(article.intro, article.emphasis);
      assert(html.includes(`<strong>${escapeHtml(emphasis)}</strong>`), `Missing keyword emphasis: ${url}`);
      assert(html.includes(`href="${article.cta.href}"`), `Missing tracked lead form link: ${url}`);
    }
    if (article.date) {
      assert(html.includes(`<meta property="article:published_time" content="${article.date}">`), `Missing article:published_time: ${url}`);
    } else {
      assert(!html.includes('property="article:published_time"'), `Unknown publication date exposed in metadata: ${url}`);
      const byline = html.match(/<p>(?:Por|By) Tironi Tech · ([\s\S]*?)<\/p>/)?.[1];
      assert(byline && !/Publicado|Published/.test(byline), `Unknown publication date exposed in byline: ${url}`);
      assert(byline.includes(`<time datetime="${article.updated}">${article.updated}</time>`), `Known update date missing from byline: ${url}`);
    }
    assert(!/datetime="(?:null|undefined|Invalid Date|1970-01-01)"/.test(html), `Invalid visible date: ${url}`);
    assert(html.includes(`<meta property="article:modified_time" content="${article.updated}">`), `Missing article:modified_time: ${url}`);
    assert(html.includes('<meta property="article:author" content="Tironi Tech">'), `Missing article:author: ${url}`);
    const schemaMatch = html.match(/<script id="tt-page-schema" type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert(schemaMatch, `Missing structured data: ${url}`);
    const graph = JSON.parse(schemaMatch[1])['@graph'];
    const posting = graph.find((node) => node['@type'] === 'BlogPosting');
    assert(posting, `Missing article schema: ${url}`);
    if (article.date) assert.equal(posting.datePublished, article.date, `Wrong publication date: ${url}`);
    else assert(!Object.hasOwn(posting, 'datePublished'), `Unknown datePublished must be omitted: ${url}`);
    assert.equal(posting.dateModified, article.updated, `Wrong modification date: ${url}`);
    for (const target of ['pt', 'en', 'es']) {
      const hasAlternate = html.includes(`hreflang="${target}"`);
      assert.equal(hasAlternate, getArticleLocales(article).includes(target), `Incorrect alternate: ${url} -> ${target}`);
    }
    assert(html.includes('<h1>'), `Missing article heading: ${url}`);
    if (locale === 'pt') {
      const revision = searchConsoleArticleRevisions[article.slug];
      if (revision) {
        assert(article.updated >= revision.updated, `Revision date was overwritten: ${url}`);
        for (const section of revision.sections || []) {
          for (const paragraph of section.paragraphs || []) {
            assert(html.includes(escapeHtml(paragraph)), `Revised content lost during filtering: ${url}`);
          }
        }
      }
      assert(html.includes(`<h1>${escapeHtml(article.title)}</h1>`), `Wrong prerendered article: ${url}`);
      const firstParagraph = article.sections.flatMap((section) => section.paragraphs || [])[0];
      if (firstParagraph) assert(html.includes(escapeHtml(firstParagraph)), `Article body absent from HTML: ${url}`);
      if (article.editorialBatch === 'tutorials-1000') {
        for (const section of article.sections) {
          for (const text of [section.heading, ...section.paragraphs, ...(section.bullets || [])]) {
            assert(html.includes(escapeHtml(text)), `Tutorial content absent from HTML: ${url}`);
          }
        }
        assert(html.includes(escapeHtml(article.visual.title)), `Missing tutorial diagram: ${url}`);
        assert.equal(posting?.headline, article.title, `Wrong schema title: ${url}`);
        const faq = graph.find((node) => node['@type'] === 'FAQPage');
        assert.equal(faq?.mainEntity?.length, article.faqs.length, `Missing FAQ schema: ${url}`);
        for (const item of article.faqs) {
          assert(html.includes(escapeHtml(item.question)) && html.includes(escapeHtml(item.answer)), `FAQ absent from visible HTML: ${url}`);
        }
        for (const source of article.sources) assert(html.includes(`href="${source.url}"`), `Missing source link: ${url}`);
      }
    }
    checked++;
  }
}
assert((await read('404.html')).includes('noindex, follow'), '404 must remain noindex');
assert(!sitemapUrls.has(`${origin}/404`), '404 must not be in the sitemap');
const leadFormUrl = `${origin}/formulario`;
const leadFormHtml = await read('formulario/index.html');
assert(sitemapUrls.has(leadFormUrl), 'Lead form must be in the sitemap');
assert(!/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(leadFormHtml), 'Lead form must remain indexable');
assert(leadFormHtml.includes(`<link rel="canonical" href="${leadFormUrl}">`), 'Lead form canonical is incorrect');
assert(leadFormHtml.includes('"@type":"ContactPage"'), 'Lead form ContactPage schema is missing');
const panelHtml = await read('painel/index.html');
assert(panelHtml.includes('noindex, nofollow, noarchive'), 'Private panel must remain noindex');
assert(!sitemapUrls.has(`${origin}/painel`), 'Private panel must not be in the sitemap');
const localizedCounts = { pt: 0, en: 0, es: 0 };
for (const url of sitemapUrls) {
  const path = new URL(url).pathname;
  const html = await read(path === '/' ? 'index.html' : `${path.slice(1)}/index.html`);
  const robotRules = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .map(([tag]) => ({ name: tag.match(/\bname=["']([^"']+)["']/i)?.[1], content: tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] || '' }))
    .filter(({ name }) => /^(robots|googlebot)$/i.test(name || ''));
  assert(robotRules.some(({ content }) => /\bindex\b/i.test(content)), `Missing index rule in sitemap page: ${url}`);
  assert(!robotRules.some(({ content }) => /\b(noindex|none)\b/i.test(content)), `Blocked page in sitemap: ${url}`);
  assert(html.includes(`<link rel="canonical" href="${url}">`), `Incorrect canonical in sitemap page: ${url}`);
  assert(/<h1(?:\s[^>]*)?>[^<]/i.test(html), `Missing visible heading in sitemap page: ${url}`);
  assert.equal([...html.matchAll(/<h1(?:\s|>)/gi)].length, 1, `Multiple main headings: ${url}`);
  if (path.startsWith('/en/')) localizedCounts.en++;
  else if (path.startsWith('/es/')) localizedCounts.es++;
  else localizedCounts.pt++;
}
const robots = await read('robots.txt');
const blogHtml = await read('blog/index.html');
const { serviceLandingPages, serviceEvidence, searchConsolePriorityServiceSlugs } = await import('../src/content/serviceLandingPages.js');
for (const page of serviceLandingPages) {
  assert(blogHtml.includes(`href="/${page.slug}"`), `Missing commercial discovery link: ${page.slug}`);
}
const homeHtml = await read('index.html');
// Experience must be readable before JavaScript runs, not only inside metadata or bundles.
const visibleBody = (html) => html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1].replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '') || '';
const homeVisibleBody = visibleBody(homeHtml);
assert(homeVisibleBody.includes('<h1>Software sob medida e automação com IA para empresas</h1>'), 'Home must state its commercial positioning in the initial H1');
const homeCommercialSection = homeVisibleBody.match(/<section id="onde-atuamos">[\s\S]*?<\/section>/)?.[0] || '';
assert(homeCommercialSection.includes(escapeHtml(homeServices.pt.title)), 'Home service section must appear in initial HTML');
for (const path of homeServicePaths) {
  assert(homeCommercialSection.includes(`href="${path}"`), `Home service section missing ${path}`);
}
for (const [question] of homeBuyingQuestions) {
  assert(homeVisibleBody.includes(escapeHtml(question)), 'Home buying questions must appear in initial HTML');
}
assert(sitemapUrls.has(`${origin}/integracao-de-sistemas`), 'Integration landing page must be in sitemap');
const integrationHtml = await read('integracao-de-sistemas/index.html');
assert(visibleBody(integrationHtml).includes('Solicitar orçamento'), 'Integration landing page must expose a commercial CTA');
assert(visibleBody(integrationHtml).includes('interesse=integracao'), 'Integration CTA must carry the service interest');
const founderSection = homeVisibleBody.match(/<article id="fundador"[^>]*>[\s\S]*?<\/article>/)?.[0];
assert(founderSection, 'Founder linked from Organization must be present before JavaScript loads');
for (const href of [founderProfile.linkedinUrl, founderProfile.businessHistoryUrl]) {
  assert(founderSection.includes(`href="${escapeHtml(href)}"`), 'Missing founder history source link');
}
for (const { period, description } of getFounderCopy('pt').milestones) {
  assert(founderSection.includes(escapeHtml(period)) && founderSection.includes(escapeHtml(description)), `Missing founder milestone: ${period}`);
}
for (const text of [corporateOverrides.pt.about.title, corporateOverrides.pt.about.description]) {
  assert(homeVisibleBody.includes(escapeHtml(text)), 'Institutional experience must be visible in the initial home HTML');
}
for (const { value, label } of heroImpactOverrides.pt.experienceProof.metrics) {
  assert(homeVisibleBody.includes(`>${escapeHtml(value)}<`) && homeVisibleBody.includes(escapeHtml(label)), `Home experience metric missing from visible HTML: ${label}`);
}
const schemaFrom = (html) => JSON.parse(html.match(/<script id="tt-page-schema" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
assert.deepEqual(schemaFrom(homeHtml), createHomeSchema(), 'Home graph must match the client-side home graph');
const listedArticleSlugs = new Set();
for (const listing of getBlogListingRoutes(coreBlogArticles)) {
  const html = await read(`${listing.path.slice(1)}/index.html`);
  assert(sitemapUrls.has(`${origin}${listing.path}`), `Blog listing missing from sitemap: ${listing.path}`);
  assert.deepEqual(schemaFrom(html), listing.schema, `Listing schema differs from its rendered route: ${listing.path}`);
  for (const article of listing.visibleArticles) {
    assert(html.includes(`href="/blog/${article.slug}"`), `Article missing from listing: ${listing.path}`);
    if (!listing.category) listedArticleSlugs.add(article.slug);
  }
  for (const target of [listing.previousPath, listing.nextPath].filter(Boolean)) {
    assert(html.includes(`href="${target}"`), `Missing crawlable pagination link: ${listing.path}`);
    assert(sitemapUrls.has(`${origin}${target}`), `Pagination points to an unpublished page: ${target}`);
  }
}
assert.equal(listedArticleSlugs.size, coreBlogArticles.length, 'Pagination must expose every selected article');
const contentMapBody = visibleBody(await read('mapa-do-site/index.html'));
for (const { slug } of buyerGuides) {
  assert(contentMapBody.includes(`href="/blog/${slug}"`), `Content map missing buyer guide: ${slug}`);
}
for (const service of serviceLandingPages) {
  const html = await read(`${service.slug}/index.html`);
  const body = visibleBody(html);
  const servicePath = `/${service.slug}`;
  const expectedGuideLinks = buyerGuides.filter(({ primaryGuide }) => primaryGuide.href === servicePath)
    .slice(0, 4).map(({ slug }) => `/blog/${slug}`);
  assert.deepEqual((buyerGuideLinksByService[servicePath] || []).map(({ href }) => href), expectedGuideLinks);
  for (const href of expectedGuideLinks) {
    assert(body.includes(`href="${href}"`), `Missing buyer guide link: ${servicePath} -> ${href}`);
    assert(sitemapUrls.has(`${origin}${href}`), `Service links to an unpublished guide: ${href}`);
  }
  for (const { value, label } of serviceEvidence) {
    assert(body.includes(`>${escapeHtml(value)}<`) && body.includes(escapeHtml(label)), `Service experience metric missing from visible HTML: ${service.slug}, ${label}`);
  }
  assert.deepEqual(schemaFrom(html), createServiceSchema(service), `Service schema differs from its client route: ${service.slug}`);
  assert(html.includes('<meta property="og:type" content="website">'), `Service is incorrectly marked as a blog article: ${service.slug}`);
  if (service.image?.startsWith('/brand/')) assert(html.includes('srcset='), `Missing responsive service image: ${service.slug}`);
  for (const item of [...(service.deliverables || []), ...(service.limits || []), ...(service.costFactors || [])]) {
    assert(html.includes(escapeHtml(item)), `Service scope missing from HTML: ${service.slug}`);
  }
}
const clubHtml = await read('club/index.html');
const commercialArticleLinks = new Map();
for (const article of blogArticles) {
  if (!article.primaryGuide) continue;
  commercialArticleLinks.set(article.primaryGuide.href, (commercialArticleLinks.get(article.primaryGuide.href) || 0) + 1);
}
for (const slug of searchConsolePriorityServiceSlugs) {
  const href = `/${slug}`;
  assert(homeHtml.includes(`href="${href}"`), `Homepage must link to priority service: ${slug}`);
  assert(clubHtml.includes(`href="${href}"`), `Club must link to priority service: ${slug}`);
  assert((commercialArticleLinks.get(href) || 0) >= 10, `Priority service needs at least ten contextual article links: ${slug}`);
  const serviceHtml = await read(`${slug}/index.html`);
  for (const relatedSlug of searchConsolePriorityServiceSlugs.filter((candidate) => candidate !== slug)) {
    assert(serviceHtml.includes(`href="/${relatedSlug}"`), `Priority service must link to related service: ${slug} -> ${relatedSlug}`);
  }
}
assert(robots.includes(`Sitemap: ${origin}/sitemap.xml`), 'robots.txt must advertise the canonical sitemap');
const hosting = JSON.parse(await readFile(resolve('vercel.json'), 'utf8'));
for (const redirect of hosting.redirects || []) {
  if (redirect.has || redirect.missing) continue;
  const pattern = '^' + redirect.source.split('/').map((segment) => segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '$';
  for (const url of sitemapUrls) assert(!new RegExp(pattern).test(new URL(url).pathname), `Redirected URL in sitemap: ${url}`);
}
console.log(JSON.stringify({ checkedArticlePages: checked, checkedCanonicalPages, sitemapType: 'urlset', sitemapUrls: sitemapUrls.size, localizedUrls: localizedCounts, status: 'passed' }, null, 2));

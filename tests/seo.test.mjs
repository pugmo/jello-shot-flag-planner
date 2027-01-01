// Run with node --test tests/seo.test.mjs. These check published-file contracts,
// not indexing, rankings or eligibility for any particular search result.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const home = 'https://jelloshotplanner.com/';
const html = read('index.html');
const head = html.match(/<head>([\s\S]*?)<\/head>/i)[1];
const tags = (source, name) => [...source.matchAll(new RegExp('<' + name + '\\b[^>]*>', 'gi'))]
  .map(([tag]) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)]
    .map(([, key, value]) => [key, value.replaceAll('&amp;', '&')])));
const meta = Object.fromEntries(tags(head, 'meta').map(t => [t.name || t.property, t.content]));
const links = tags(head, 'link');
const jsonLD = () => [...head.matchAll(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/g)]
  .flatMap(([, data]) => {
    const parsed = JSON.parse(data);
    assert.equal(parsed['@context'], 'https://schema.org');
    return parsed['@graph'] || parsed;
  });
const pngSize = url => {
  const { origin, pathname } = new URL(url, home);
  assert.equal(origin, new URL(home).origin);
  const png = readFileSync(new URL('..' + pathname, import.meta.url));
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

test('one canonical home URL, consistent across the sitemap, robots and Open Graph', () => {
  assert.deepEqual(links.filter(t => t.rel === 'canonical').map(t => t.href), [home]);
  assert.equal(meta['og:url'], home);
  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), [home]);
  assert.ok(read('robots.txt').includes('Sitemap: ' + home + 'sitemap.xml'));
});

test('search crawlers can access the planner and its images', () => {
  assert.doesNotMatch([meta.robots, meta.googlebot].join(' '), /\b(noindex|none|noimageindex)\b/i);
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent:\s*\*\s*$/im);
  assert.doesNotMatch(robots, /^Disallow:\s*\/(?:\s*$|\*|og-image\.png|favicon\.png)/im);
});

test('one title, visible heading and snippet describe photo planning and recipes', () => {
  assert.equal(tags(head, 'title').length, 1);
  assert.equal(tags(html, 'h1').length, 1);
  assert.match(head, /<title>Jello Shot Planner[^<]*recipe/i);
  assert.match(meta.description, /photo/i);
  assert.match(meta.description, /recipe/i);
  assert.match(meta.description, /jello shot/i);
});

test('site identity agrees with the app, the offer and the visible heading', () => {
  const graph = jsonLD();
  const site = graph.find(n => n['@type'] === 'WebSite');
  const app = graph.find(n => n['@type'] === 'WebApplication');
  assert.equal(site?.url, home);
  assert.equal(app?.url, home);
  assert.equal(site.name, app.name);
  assert.equal(site.name, meta['og:site_name']);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)[1].replace(/<[^>]*>/g, '').trim();
  assert.ok(h1.includes(site.name));
  assert.equal(Number(app.offers.price), 0);
  assert.equal(app.isPartOf['@id'], site['@id']);
});

test('social card URL, size and alternative text match its local PNG', () => {
  const url = meta['og:image'];
  assert.equal(meta['twitter:image'], url);
  assert.equal(meta['twitter:card'], 'summary_large_image');
  assert.deepEqual(pngSize(url), ['width', 'height'].map(k => Number(meta['og:image:' + k])));
  assert.ok(meta['og:image:alt']?.trim());
  assert.equal(meta['twitter:image:alt'], meta['og:image:alt']);
});

test('favicon is a crawlable square PNG with an accurate size declaration', () => {
  const icon = links.find(t => t.rel === 'icon');
  const [width, height] = pngSize(icon.href);
  assert.equal(width, height);
  assert.ok(width > 48);
  assert.equal(icon.sizes, width + 'x' + height);
});

test('recipe and photo help are in the HTML, with working jump links', () => {
  const guide = html.match(/<section[^>]+class="faq\b[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(guide);
  assert.match(guide, /photo/i);
  assert.match(guide, /gelatin/i);
  assert.match(guide, /alcohol-free/i);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  for (const {href} of tags(html, 'a')) {
    if (href?.startsWith('#')) assert.ok(ids.includes(href.slice(1)), 'missing target ' + href);
  }
});

test('off-site sponsor links are marked and all images include alt attributes', () => {
  for (const image of tags(html, 'img')) assert.ok('alt' in image, image.src);
  for (const a of tags(html, 'a').filter(a => a.class?.includes('ad-slot'))) {
    assert.match(a.rel, /\bsponsored\b/);
  }
});

test('unknown paths return a dedicated Cloudflare Pages error page with a route home', () => {
  const errorPage = read('404.html');
  assert.match(errorPage, /<meta name="robots" content="noindex"/);
  assert.ok(tags(errorPage, 'a').some(t => t.href === '/'));
});

test('the social preview template is excluded from search', () => {
  assert.match(read('og-image.html'), /<meta name="robots" content="noindex"/);
});

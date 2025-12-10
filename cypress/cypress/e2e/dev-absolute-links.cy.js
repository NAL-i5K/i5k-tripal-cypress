// Audit dev pages for hard-coded *prod* anchors: https://i5k.nal.usda.gov/...
// Flags only <a href="https://i5k.nal.usda.gov/..."> (or protocol-relative //i5k.nal.usda.gov/...)
// Suggests relative replacement: /path?query#hash
// Pagination-aware, polite, soft-fail by default. Writes JSON + CSV.

// ========= Configure here =========
const ORIGIN       = 'https://i5k-dev.nal.usda.gov';
const CURRENT_HOST = 'i5k-dev.nal.usda.gov';
const PROD_HOST    = 'i5k.nal.usda.gov';              // the ONLY host we flag

const SEEDS = ['/', '/organism', '/data', '/contact']; // add more hubs if needed

// Optional allowlist: prod URLs that are *meant* to be absolute (regex fragments, case-insensitive)
const ALLOWLIST = [
  // 'genomics-workspace',  // add patterns if there truly are prod-only absolute anchors
];

const EXCLUDE_PATHS = ['^/user','^/admin','^/logout','^/login','^/search','^/sso','^/ajax'];

const PAGINATED_PATHS   = ['^/organism','^/bio_data','^/data','^/publication','^/content','^/taxonomy/term','^/node'];
const PAGINATION_PARAMS = ['page'];

const MAX_PAGES   = Number(Cypress.env('MAX_PAGES')   || 4000);
const MAX_DEPTH   = Number(Cypress.env('MAX_DEPTH')   || 6);
const REPORT_DIR  = Cypress.env('REPORT_DIR')  || 'cypress/reports';
const REPORT_BASE = Cypress.env('REPORT_BASENAME') || 'hardcoded-prod-anchors-dev';

const REQUEST_DELAY_MS_DEFAULT = Number(Cypress.env('REQUEST_DELAY_MS') || 1200);
const LOG_EVERY_N = Number(Cypress.env('LOG_EVERY_N') || 100);

// Obvious assets we never try to GET as pages
const ASSET_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|tsv|txt|fasta|fa|gff|bam|sam|vcf|bz2|gz|zip|tgz|tar|rar|7z|png|jpe?g|gif|svg|mp4|mov|webm|mp3|wav)(\?|$)/i;
// ==================================

// ---- helpers ----
const normRegexes = (arr) => arr.map((p) => new RegExp(p));
const normAllow   = (arr) => arr.map((p) => new RegExp(p, 'i'));
const isHtml = (t) => typeof t === 'string' && /<(html|body)|<!doctype html/i.test(t);

// single CSV helper
const textToCsv = (rows) =>
  rows.map((r) => r.map((c) => `"${(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PROD_ABS_RE = new RegExp(`^(?:https?:)?\\/\\/${esc(PROD_HOST)}(?=\\/|$)`, 'i');

function isPaginatedPath(pathname, paginatedRes) {
  return paginatedRes.some((rx) => rx.test(pathname));
}

function normalizeUrl(absUrl, paginatedRes) {
  try {
    const u = new URL(absUrl);
    u.hash = '';
    if (isPaginatedPath(u.pathname, paginatedRes)) {
      const keep = new URLSearchParams();
      for (const [k, v] of u.searchParams.entries()) {
        if (PAGINATION_PARAMS.includes(k)) keep.append(k, v);
      }
      u.search = keep.toString() ? `?${keep.toString()}` : '';
    } else {
      u.search = '';
    }
    if (u.pathname.endsWith('/') && u.pathname !== '/') u.pathname = u.pathname.replace(/\/+$/, '');
    return u.href;
  } catch { return null; }
}

const toAbs = (href) => { try { return new URL(href, ORIGIN).href; } catch { return null; } };

function isCrawlableSameHost(absUrl, excludeRes) {
  try {
    const u = new URL(absUrl);
    if (u.hostname !== CURRENT_HOST) return false;
    return !excludeRes.some((rx) => rx.test(u.pathname));
  } catch { return false; }
}

// HEAD probe so we only GET HTML (prevents downloads/timeouts)
function headIsHtml(url) {
  return cy.request({ url, method: 'HEAD', failOnStatusCode: false, timeout: 10000 })
    .then((res) => {
      const headers = res.headers || {};
      const ct = (headers['content-type'] || headers['Content-Type'] || '').toString();
      const cd = (headers['content-disposition'] || headers['Content-Disposition'] || '').toString();
      const looksHtml = /^text\/html/i.test(ct);
      const looksAttachment = /attachment/i.test(cd);
      return looksHtml && !looksAttachment;
    });
}

const waitMs = (ms) => cy.wait(Math.max(1, ms));
const parseRetryAfter = (v) => {
  if (!v) return null;
  const n = Number(v);
  if (!Number.isNaN(n)) return n * 1000;
  const d = Date.parse(v);
  return Number.isNaN(d) ? null : Math.max(0, d - Date.now());
};

function getRobotsDelayMs() {
  return cy.request({ url: `${ORIGIN}/robots.txt`, failOnStatusCode: false })
    .then((res) => {
      const body = typeof res.body === 'string' ? res.body : '';
      const lines = body.split(/\r?\n/);
      let inStar = false, delay = null;
      for (const line of lines) {
        const t = line.trim();
        if (/^User-agent:\s*\*/i.test(t)) { inStar = true; continue; }
        if (/^User-agent:/i.test(t) && !/^User-agent:\s*\*/i.test(t)) { inStar = false; }
        if (inStar) {
          const m = t.match(/^Crawl-delay:\s*([0-9.]+)/i);
          if (m) { delay = Number(m[1]); break; }
        }
      }
      return delay ? delay * 1000 : null;
    });
}

// Auto-seed top-nav links from homepage
function discoverTopNavSeeds(paginatedRes, excludeRes) {
  return cy.request({ url: ORIGIN, failOnStatusCode: false, headers: { Accept: 'text/html' } })
    .then((res) => {
      const html = res.body;
      if (!isHtml(html)) return [];
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const found = new Set();
      const navSelectors = [
        'nav[role="navigation"] a[href]',
        '#block-mainnavigation a[href]',
        '.menu--main a[href]',
        'ul.menu a[href]',
      ];
      doc.querySelectorAll(navSelectors.join(',')).forEach((a) => {
        const href = a.getAttribute('href'); if (!href) return;
        const abs = toAbs(href); if (!abs) return;
        if (ASSET_EXT_RE.test(abs)) return;
        const norm = normalizeUrl(abs, paginatedRes);
        if (!norm) return;
        if (isCrawlableSameHost(norm, excludeRes)) found.add(norm);
      });
      return Array.from(found);
    });
}

// *** Core scanner: ONLY <a href> that literally targets PROD_HOST in the raw attribute ***
function scanProdAnchors(doc, pageUrl, allowlistRe) {
  const offenders = [];
  const perPageDedup = new Set();            // dedupe same href on same page

  doc.querySelectorAll('a[href]').forEach((a) => {
    const raw = a.getAttribute('href') || '';
    if (!raw) return;
    if (/^(#|mailto:|javascript:)/i.test(raw)) return;

    // Match absolute prod links: https://i5k.nal.usda.gov/... OR //i5k.nal.usda.gov/...
    if (!PROD_ABS_RE.test(raw)) return;

    // Build a canonical absolute for allowlist check + suggestion
    const absolute = raw.startsWith('//') ? `https://${PROD_HOST}${raw.replace(/^\/\/[^/]+/, '')}` : raw;

    if (allowlistRe.some((rx) => rx.test(absolute))) return;

    let suggestion = '/';
    try {
      const u = new URL(absolute);
      suggestion = `${u.pathname}${u.search}${u.hash}`;
    } catch { /* keep default */ }

    const key = `${pageUrl}|${absolute}`;
    if (perPageDedup.has(key)) return;
    perPageDedup.add(key);

    const text = (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    offenders.push({
      page: pageUrl,
      where: 'anchor',
      tag: 'a',
      attr: 'href',
      value: absolute,
      suggestion,
      linkText: text,
    });
  });

  return offenders;
}

// Discover more crawlable dev pages
function extractInternalLinks(doc, paginatedRes, excludeRes) {
  const urls = new Set();

  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (!href) return;
    if (/^(#|mailto:|javascript:)/i.test(href)) return;
    const abs = toAbs(href); if (!abs) return;
    if (!isCrawlableSameHost(abs, excludeRes)) return;
    if (ASSET_EXT_RE.test(abs)) return;
    const norm = normalizeUrl(abs, paginatedRes);
    if (norm) urls.add(norm);
  });

  // rel="next"
  doc.querySelectorAll('link[rel="next"], a[rel="next"]').forEach((n) => {
    const href = n.getAttribute('href'); if (!href) return;
    const abs = toAbs(href); if (!abs) return;
    if (!isCrawlableSameHost(abs, excludeRes)) return;
    const norm = normalizeUrl(abs, paginatedRes);
    if (norm) urls.add(norm);
  });

  // Drupal pager (?page=N)
  doc.querySelectorAll('.pager, .pager__items, .pager__item a[href*="?page="], nav.pager a[href*="?page="]').forEach((a) => {
    const href = a.getAttribute('href') || a.href; if (!href) return;
    const abs = toAbs(href); if (!abs) return;
    if (!isCrawlableSameHost(abs, excludeRes)) return;
    const norm = normalizeUrl(abs, paginatedRes);
    if (norm) urls.add(norm);
  });

  return Array.from(urls);
}

// -------------- TEST --------------
describe('i5k-dev: hard-coded *prod* anchors audit', () => {
  it('crawls dev and reports anchors pointing at prod (suggest relative)', () => {
    const allowRe      = normAllow(ALLOWLIST);
    const excludeRes   = normRegexes(EXCLUDE_PATHS);
    const paginatedRes = normRegexes(PAGINATED_PATHS);

    const queue = [];
    const seen  = new Set();
    let offenders = [];
    let processed = 0;
    let delayMs = REQUEST_DELAY_MS_DEFAULT;

    // seed
    SEEDS.forEach((path) => {
      const abs = toAbs(path);
      const norm = abs && normalizeUrl(abs, paginatedRes);
      if (norm && !seen.has(norm)) { queue.push({ url: norm, depth: 0 }); seen.add(norm); }
    });

    cy.wrap(null)
      .then(() => discoverTopNavSeeds(paginatedRes, excludeRes).then((autoSeeds) => {
        autoSeeds.forEach((u) => { if (!seen.has(u)) { queue.push({ url: u, depth: 0 }); seen.add(u); } });
        cy.log(`Auto-seeded ${autoSeeds.length} top-nav links.`);
      }))
      .then(() => getRobotsDelayMs().then((ms) => {
        delayMs = Math.max(delayMs, ms || 0);
        cy.log(`Using delay ${delayMs}ms between requests.`);
      }))
      .then(function processNext() {
        if (!queue.length || seen.size >= MAX_PAGES) return;

        const { url, depth } = queue.shift();

        if (ASSET_EXT_RE.test(url)) {
          processed += 1;
          if (processed % LOG_EVERY_N === 0) cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size})`);
          return waitMs(delayMs).then(processNext);
        }

        return headIsHtml(url).then((isHtmlLike) => {
          if (!isHtmlLike) {
            processed += 1;
            if (processed % LOG_EVERY_N === 0) cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size})`);
            return waitMs(delayMs).then(processNext);
          }

          return cy.request({
            url,
            failOnStatusCode: false,                            // don't abort on 4xx/5xx
            headers: { Accept: 'text/html', 'X-Crawler': 'i5k-dev-hardcoded-prod-anchors' },
          }).then((res) => {
            const { status, headers } = res;
            if (status === 429 || status === 503) {
              const ra = parseRetryAfter(headers && (headers['retry-after'] || headers['Retry-After']));
              const backoff = ra ?? Math.min(30000, delayMs * 4);
              cy.log(`Backoff ${backoff}ms due to ${status} on ${url}`);
              queue.push({ url, depth }); // requeue
              return waitMs(backoff);
            }

            const body = res.body;
            if (!isHtml(body)) return;

            const doc = new DOMParser().parseFromString(body, 'text/html');

            // *** only anchors to prod ***
            offenders = offenders.concat(
              scanProdAnchors(doc, url, allowRe)
            );

            // discover more internal pages
            if (depth < MAX_DEPTH) {
              extractInternalLinks(doc, paginatedRes, excludeRes).forEach((nextUrl) => {
                if (!seen.has(nextUrl)) { seen.add(nextUrl); queue.push({ url: nextUrl, depth: depth + 1 }); }
              });
            }

            processed += 1;
            if (processed % LOG_EVERY_N === 0) {
              cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size})`);
            }
          }).then(() => waitMs(delayMs)).then(processNext);
        });
      })
      .then(() => {
        const headers = ['page', 'tag', 'attr', 'value', 'suggestion', 'linkText'];
        const rows = [headers, ...offenders.map((o) => [
          o.page, o.tag, o.attr, o.value, o.suggestion, (o.linkText || '')
        ])];

        cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}.json`, offenders);         // persist artifacts
        cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}.csv`, textToCsv(rows));

        if (offenders.length) {
          cy.log(`Found ${offenders.length} hard-coded prod anchors (first 20 shown):`);
          offenders.slice(0, 20).forEach((o) =>
            cy.log(`${o.tag}[${o.attr}] ${o.value} → ${o.suggestion}  [${o.linkText}]`)
          );
        }

        const shouldFail = Cypress.env('FAIL_ON_OFFENDERS') === true || Cypress.env('FAIL_ON_OFFENDERS') === 'true';
        if (shouldFail) {
          expect(offenders, 'no hard-coded prod anchors').to.have.length(0);
        } else {
          cy.log(`SOFT-FAIL MODE: ${offenders.length} offenders found — reports written.`);
        }
      });
  });
});



// HOW TO RUN IT:
//headless
//npx cypress run --spec "cypress/e2e/dev-absolute-links.cy.js"

// or open the runner
//npx cypress open

// Reports land in:
//cypress/reports/absolute-links-dev.json
//cypress/reports/absolute-links-dev.csv

//To slow it further on dev (gentler crawl):
//REQUEST_DELAY_MS=3000 MAX_DEPTH=5 MAX_PAGES=6000 npx cypress run --spec "cypress/e2e/dev-absolute-links-crawl.cy.js"

//If you want CI to fail when offenders exist:
//CYPRESS_FAIL_ON_OFFENDERS=true npx cypress run --spec "cypress/e2e/dev-absolute-links-crawl.cy.js"

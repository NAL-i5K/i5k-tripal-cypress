// Crawl https://i5k.nal.usda.gov and report BROKEN LINKS
// - BFS like your working absolute-links crawler (hundreds of pages)
// - For assets (pdf/zip/img/etc.): HEAD ONLY (no GET) to avoid timeouts
// - For pages: HEAD → GET fallback
// - Internal links always checked; externals optional (CHECK_EXTERNAL)
// - Soft-fail by default; writes JSON + CSV

//// ========= CONFIG =========
const ORIGIN = 'https://i5k.nal.usda.gov';
const CURRENT_HOST = 'i5k.nal.usda.gov';

// Seeds (broad but finite)
const SEEDS = [
'/', // homepage
'/organism-overview', // organism landing
'/data-downloads',
'/tutorials-and-resources',
'/tools',
'/about-us',
'/contact',
// ensure we enter bio_data subtree
'/bio_data/836548',
'/bio_data/836690',
'/bio_data/836689',
];

// Skip these paths for crawling
const EXCLUDE_PATHS = ['^/user','^/admin','^/logout','^/login','^/search','^/sso','^/ajax'];

// Listing pages where we keep ?page=N when de-duping
const PAGINATED_PATHS = ['^/organism-overview','^/bio_data','^/data','^/publication','^/content','^/taxonomy/term','^/node'];
const PAGINATION_PARAMS = ['page'];

// Limits & reporting
const MAX_PAGES = Number(Cypress.env('MAX_PAGES') || 6000);
const MAX_DEPTH = Number(Cypress.env('MAX_DEPTH') || 8);
const REPORT_DIR = Cypress.env('REPORT_DIR') || 'cypress/reports';
const REPORT_BASE = Cypress.env('REPORT_BASENAME') || 'broken-links-prod';

// Politeness & logging
const REQUEST_DELAY_MS_DEFAULT = Number(Cypress.env('REQUEST_DELAY_MS') || 1200);
const LOG_EVERY_N = Number(Cypress.env('LOG_EVERY_N') || 100);

// External link checking
const CHECK_EXTERNAL = String(Cypress.env('CHECK_EXTERNAL') || 'false').toLowerCase() === 'true';

// Obvious non-HTML assets (never GET as a page or link check)
const ASSET_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|tsv|txt|fasta|fa|gff|bam|sam|vcf|bz2|gz|zip|tgz|tar|rar|7z|png|jpe?g|gif|svg|mp4|mov|webm|mp3|wav)(\?|$)/i;
//// ==========================

//// ---- helpers (same style as your working script) ----
const normRegexes = (arr) => arr.map((p) => new RegExp(p));
const isHtml = (t) => typeof t === 'string' && /<(html|body)|<!doctype html/i.test(t);

const textToCsv = (rows) =>
rows.map((r) => r.map((c) => `"${(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

const toAbs = (href) => { try { return new URL(href, ORIGIN).href; } catch { return null; } };

function isCrawlableSameHost(absUrl, excludeRes) {
try {
const u = new URL(absUrl);
if (u.hostname !== CURRENT_HOST) return false;
return !excludeRes.some((rx) => rx.test(u.pathname));
} catch { return false; }
}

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

// Only GET HTML pages in the crawl
function headIsHtml(url) {
return cy.request({ url, method: 'HEAD', failOnStatusCode: false, timeout: 10000 })
.then(
(res) => {
const headers = (res && res.headers) ? res.headers : {};
const ct = (headers['content-type'] || headers['Content-Type'] || '').toString();
const cd = (headers['content-disposition'] || headers['Content-Disposition'] || '').toString();
const looksHtml = /^text\/html/i.test(ct);
const looksAttachment = /attachment/i.test(cd);
return looksHtml && !looksAttachment;
},
() => false
);
}

const waitMs = (ms) => cy.wait(Math.max(1, ms));

function extractAnchors(doc) {
const anchors = [];
doc.querySelectorAll('a[href]').forEach((a) => {
const raw = a.getAttribute('href'); if (!raw) return;
if (/^(#|mailto:|javascript:)/i.test(raw)) return;
const abs = toAbs(raw); if (!abs) return;
anchors.push({ raw, abs, text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140) });
});
return anchors;
}

function extractInternalLinks(doc, paginatedRes, excludeRes) {
const urls = new Set();

// anchors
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

// Safe status + redirect extraction
const safeStatus = (res, def = null) => (res && typeof res.status === 'number') ? res.status : def;
const finalFrom = (res, def) => {
if (!res) return def;
if (Array.isArray(res.redirects) && res.redirects.length) {
const last = String(res.redirects[res.redirects.length - 1]);
const m = /^(?:\d{3}:\s*)?.*?\s->\s(.*)$/.exec(last);
return m ? m[1] : def;
}
return def;
};

const isAssetUrl = (url) => ASSET_EXT_RE.test(url);

// HEAD-only check for assets (never GET)
function checkAssetLink(url) {
return cy.request({
url,
method: 'HEAD',
failOnStatusCode: false,
followRedirect: true,
timeout: 10000, // shorter
}).then(
(headRes) => ({
ok: safeStatus(headRes, 0) < 400,
status: safeStatus(headRes, null),
finalUrl: finalFrom(headRes, url),
note: 'asset HEAD',
}),
// network/timeout → consider broken but keep running
() => ({ ok: false, status: null, finalUrl: url, note: 'asset HEAD network/timeout' })
);
}

// Page check: HEAD → GET fallback
function checkPageLink(url) {
const tryGet = () => cy.request({
url,
method: 'GET',
failOnStatusCode: false,
followRedirect: true,
headers: { Accept: 'text/html' },
timeout: 25000,
}).then(
(getRes) => ({
ok: safeStatus(getRes, 0) < 400,
status: safeStatus(getRes, null),
finalUrl: finalFrom(getRes, url),
note: 'page GET',
}),
() => ({ ok: false, status: null, finalUrl: url, note: 'page GET network/timeout' })
);

return cy.request({
url,
method: 'HEAD',
failOnStatusCode: false,
followRedirect: true,
timeout: 15000,
}).then(
(headRes) => {
const st = safeStatus(headRes, 0);
// If HEAD unsupported/ambiguous, fall back to GET
if (st === 405 || st === 501 || st === 0) return tryGet();
return { ok: st < 400, status: safeStatus(headRes, null), finalUrl: finalFrom(headRes, url), note: 'page HEAD' };
},
// HEAD failed → GET
() => tryGet()
);
}

// Smart checker: choose asset or page path
function checkLink(url) {
if (isAssetUrl(url)) return checkAssetLink(url);
return checkPageLink(url);
}
//// --------------------------------

describe('i5k PROD: broken links audit (BFS, asset-safe)', () => {
it('crawls and reports broken links', () => {
const excludeRes = normRegexes(EXCLUDE_PATHS);
const paginatedRes = normRegexes(PAGINATED_PATHS);

const queue = [];
const seen = new Set(); // normalized page URLs
const checkedLinks = new Set(); // absolute hrefs already checked
let broken = []; // { page, href, status, finalUrl, type, note, linkText }
let processed = 0;
let delayMs = REQUEST_DELAY_MS_DEFAULT;

// seed the queue (like your working absolute-links crawler)
SEEDS.forEach((path) => {
const abs = toAbs(path);
const norm = abs && normalizeUrl(abs, paginatedRes);
if (norm && !seen.has(norm)) { queue.push({ url: norm, depth: 0 }); seen.add(norm); }
});

const processNext = () => {
if (!queue.length || seen.size >= MAX_PAGES) return;

const { url, depth } = queue.shift();

// Skip obvious asset URLs as "pages"
if (ASSET_EXT_RE.test(url)) {
processed += 1;
if (processed % LOG_EVERY_N === 0) cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size})`);
return waitMs(delayMs).then(processNext);
}

// Only GET HTML pages
return headIsHtml(url).then((isHtmlLike) => {
if (!isHtmlLike) {
processed += 1;
if (processed % LOG_EVERY_N === 0) cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size})`);
return waitMs(delayMs).then(processNext);
}

return cy.request({
url,
failOnStatusCode: false, // do not abort on 4xx/5xx
headers: { Accept: 'text/html', 'X-Crawler': 'i5k-prod-broken-links' },
}).then((res) => {
const body = res && res.body;
if (!isHtml(body)) return;

const doc = new DOMParser().parseFromString(String(body), 'text/html');

// 1) Extract anchors on this page
const anchors = extractAnchors(doc);

// 2) Check anchors (internal always; external only if enabled)
const toCheck = anchors.filter((a) => {
try { return new URL(a.abs).hostname === CURRENT_HOST || CHECK_EXTERNAL; }
catch { return CHECK_EXTERNAL; }
});

// Check each link once overall
return cy.wrap(toCheck).each(({ abs, text }) => {
if (checkedLinks.has(abs)) return;
checkedLinks.add(abs);

return checkLink(abs).then((result) => {
if (!result || result.ok) return;
const type = (new URL(abs, ORIGIN).hostname === CURRENT_HOST) ? 'internal' : 'external';
broken.push({
page: url,
href: abs,
status: result.status,
finalUrl: result.finalUrl,
type,
note: result.note || '',
linkText: text,
});
});
}).then(() => {
// 3) Discover more internal pages for BFS (pagination-aware)
if (depth < MAX_DEPTH) {
extractInternalLinks(doc, paginatedRes, excludeRes).forEach((nextUrl) => {
if (!seen.has(nextUrl)) { seen.add(nextUrl); queue.push({ url: nextUrl, depth: depth + 1 }); }
});
}

processed += 1;
if (processed % LOG_EVERY_N === 0) {
cy.log(`Processed ${processed} pages... (queue: ${queue.length}, seen: ${seen.size}, checked links: ${checkedLinks.size})`);
}
});
}).then(() => waitMs(delayMs)).then(processNext);
});
};

cy.wrap(null).then(processNext).then(() => {
// Write reports (JSON + CSV)
const headers = ['page', 'href', 'status', 'finalUrl', 'type', 'note', 'linkText'];
const rows = [headers, ...broken.map((b) => [
b.page, b.href, String(b.status ?? ''), b.finalUrl, b.type, b.note, (b.linkText || ''),
])];

cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}.json`, broken);
cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}.csv`, textToCsv(rows));

if (broken.length) {
cy.log(`BROKEN LINKS FOUND: ${broken.length} (first 20)`);
broken.slice(0, 20).forEach((b) =>
cy.log(`[${b.type}] ${b.href} (status: ${b.status ?? 'ERR'}) ← on ${b.page}`)
);
} else {
cy.log('No broken links detected.');
}

const shouldFail = String(Cypress.env('FAIL_ON_BROKEN') || 'false').toLowerCase() === 'true';
if (shouldFail) {
expect(broken, 'no broken links').to.have.length(0);
} else {
cy.log(`SOFT-FAIL MODE: ${broken.length} broken links — reports written.`);
}
});
});
});



//How to open Cypress GUI using command line command
//CHECK_EXTERNAL=true npx cypress open (Linux)
//set CHECK_EXTERNAL=true && npx cypress open (Windows)
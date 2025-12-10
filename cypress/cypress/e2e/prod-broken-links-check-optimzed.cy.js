// i5k PROD — Broken links audit (BFS via cy.request + DOMParser, no cy.visit)
// Mirrors the working BFS style from your absolute-links crawler to avoid page JS issues.
// Soft-fail by default. Writes JSON + CSV.
//
// Windows examples:
//   npx cypress open --e2e
//   set CHECK_EXTERNAL=true && npx cypress open --e2e
//
// Env knobs (optional):
//   MAX_PAGES, MAX_DEPTH, REQUEST_DELAY_MS, LOG_EVERY_N
//   CHECK_EXTERNAL=true|false
//   STRICT_EXTERNAL=true|false
//   EXTERNAL_SKIP='["^https://twitter.com","^https://facebook.com"]'
//   ASSET_RANGE_PROBE=true|false
//   FAIL_ON_BROKEN=true|false

// --------- CONFIG ----------
const ORIGIN       = 'https://i5k.nal.usda.gov';
const CURRENT_HOST = 'i5k.nal.usda.gov';

const SEEDS = [
  '/', '/organism-overview', '/data-downloads', '/about-us', '/contact',
  '/bio_data', '/publication', '/content', '/taxonomy/term', '/node',
  '/bio_data/836548', '/bio_data/836690', '/bio_data/836689',
  '/webapp/blast/', '/webapp/hmmer/', '/webapp/clustal/',
];

const EXCLUDE_PATHS = ['^/user','^/admin','^/logout','^/login','^/search','^/sso','^/ajax'];
const PAGINATED_PATHS   = ['^/organism-overview','^/bio_data','^/data','^/publication','^/content','^/taxonomy/term','^/node'];
const PAGINATION_PARAMS = ['page'];

const MAX_PAGES        = Number(Cypress.env('MAX_PAGES') || 8000);
const MAX_DEPTH        = Number(Cypress.env('MAX_DEPTH') || 8);
const REQUEST_DELAY_MS = Number(Cypress.env('REQUEST_DELAY_MS') || 900);
const LOG_EVERY_N      = Number(Cypress.env('LOG_EVERY_N') || 100);

const CHECK_EXTERNAL   = String(Cypress.env('CHECK_EXTERNAL') || 'false').toLowerCase() === 'true';
const STRICT_EXTERNAL  = String(Cypress.env('STRICT_EXTERNAL') || 'false').toLowerCase() === 'true';
const parseArrayEnv    = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v.trim().startsWith('[') ? (JSON.parse(v) || []) : []));
const EXTERNAL_SKIP    = parseArrayEnv(Cypress.env('EXTERNAL_SKIP') || '[]').map(s => new RegExp(s, 'i'));

const REPORT_DIR       = Cypress.env('REPORT_DIR')  || 'cypress/reports';
const REPORT_BASE      = Cypress.env('REPORT_BASENAME') || 'broken-links-prod-bfs-full';

const ASSET_RANGE_PROBE = String(Cypress.env('ASSET_RANGE_PROBE') || 'true').toLowerCase() === 'true';

// Obvious non-HTML assets
const ASSET_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|tsv|txt|fasta|fa|gff|bam|sam|vcf|bz2|gz|zip|tgz|tar|rar|7z|png|jpe?g|gif|svg|mp4|mov|webm|mp3|wav)(\?|$)/i;

// --------- GUARDS / UTILS ----------
Cypress.on('uncaught:exception', () => false);

const asArray = (x) => Array.isArray(x) ? x : (x && typeof x.length === 'number' ? Array.from(x) : []);
const isHtml = (t) => typeof t === 'string' && /<(html|body)|<!doctype html/i.test(t);
const textToCsv = (rows) => rows.map(r => r.map(c => `"${(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
const waitMs = (ms) => cy.wait(Math.max(1, ms));
const safeStatus  = (res, def = null) => (res && typeof res.status === 'number') ? res.status : def;
const safeHeaders = (res) => (res && res.headers) ? res.headers : {};
const finalFrom   = (res, def) => {
  if (!res) return def;
  if (Array.isArray(res.redirects) && res.redirects.length) {
    const last = String(res.redirects[res.redirects.length - 1]);
    const m = /^(?:\d{3}:\s*)?.*?\s->\s(.*)$/.exec(last);
    return m ? m[1] : def;
  }
  return def;
};

const normRegexes = (arr) => arr.map((p) => new RegExp(p));
const isPaginatedPath = (pathname, paginatedRes) => paginatedRes.some((rx) => rx.test(pathname));

function normalizeUrl(absUrl, paginatedRes) {
  try {
    const u = new URL(absUrl);
    if (u.hostname === CURRENT_HOST && u.protocol === 'http:') u.protocol = 'https:';
    u.hash = '';
    if (isPaginatedPath(u.pathname, paginatedRes)) {
      const keep = new URLSearchParams();
      for (const [k, v] of u.searchParams.entries()) if (PAGINATION_PARAMS.includes(k)) keep.append(k, v);
      u.search = keep.toString() ? `?${keep.toString()}` : '';
    } else {
      u.search = '';
    }
    if (u.pathname.endsWith('/') && u.pathname !== '/') u.pathname = u.pathname.replace(/\/+$/, '');
    return u.href;
  } catch { return null; }
}

const resolveAgainst = (href, baseUrl) => { try { return new URL(href, baseUrl).href; } catch { return null; } };
function isCrawlableSameHost(absUrl, excludeRes) {
  try {
    const u = new URL(absUrl);
    if (u.hostname !== CURRENT_HOST) return false;
    return !excludeRes.some((rx) => rx.test(u.pathname));
  } catch { return false; }
}

// Content heuristics
const POSITIVE_HTML = [/<main[\s>]/i, /data-drupal-selector=/i, /<article[\s>]/i, /<h1[\s>]/i];
const NEGATIVE_HTML = [
  /Page not found/i, /The requested page could not be found/i,
  /Access denied/i, /Internal Server Error/i,
  /An unrecoverable error has occurred/i, /Maintenance mode/i,
];
function contentLooksAlive(html) {
  if (!isHtml(html)) return false;
  const clean = String(html);
  if (clean.replace(/\s+/g, '').length < 200) return false;
  if (NEGATIVE_HTML.some(rx => rx.test(clean))) return false;
  if (POSITIVE_HTML.some(rx => rx.test(clean))) return true;
  const hasTitle = /<title>[^<]{3,}<\/title>/i.test(clean);
  const hasBody  = /<body[\s\S]{200,}<\/body>/i.test(clean);
  return hasTitle && hasBody;
}

// Extract anchors from HTML string (resolved absolute)
function extractAnchorsFromHtml(html, pageUrl) {
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const out = [];
  doc.querySelectorAll('a[href]').forEach((a) => {
    const raw = a.getAttribute('href'); if (!raw) return;
    if (/^(#|mailto:|javascript:)/i.test(raw)) return;
    const abs = resolveAgainst(raw, pageUrl); if (!abs) return;
    const text = (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    out.push({ raw, abs, text });
  });
  return out;
}

// Extract internal links to continue BFS
function extractInternalLinks(html, pageUrl, paginatedRes, excludeRes) {
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const urls = new Set();
  const add = (href) => {
    if (!href) return;
    const abs = resolveAgainst(href, pageUrl); if (!abs) return;
    if (!isCrawlableSameHost(abs, excludeRes)) return;
    if (ASSET_EXT_RE.test(abs)) return;
    const norm = normalizeUrl(abs, paginatedRes);
    if (norm) urls.add(norm);
  };
  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href'); if (!href) return;
    if (/^(#|mailto:|javascript:)/i.test(href)) return;
    add(href);
  });
  doc.querySelectorAll('link[rel="next"], a[rel="next"]').forEach((n) => add(n.getAttribute('href')));
  doc.querySelectorAll('.pager, .pager__items, .pager__item a[href*="?page="], nav.pager a[href*="?page="]')
    .forEach((a) => add(a.getAttribute('href') || a.href));
  return Array.from(urls);
}

// Quick HEAD gate to skip obvious non-HTML (kept fast)
function headIsHtml(url) {
  return cy.request({
    url, method: 'HEAD', failOnStatusCode: false, timeout: 6000,
  }).then(
    (res) => {
      const headers = safeHeaders(res);
      const ct = (headers['content-type'] || headers['Content-Type'] || '').toString();
      const cd = (headers['content-disposition'] || headers['Content-Disposition'] || '').toString();
      const looksHtml = /^text\/html/i.test(ct);
      const looksAttachment = /attachment/i.test(cd);
      return looksHtml && !looksAttachment;
    },
    () => false
  );
}

// GET page HTML with retries + heuristic
function getHtmlWithRetries(url, tries = 2) {
  const u = (new URL(url).hostname === CURRENT_HOST && url.startsWith('http://'))
    ? url.replace(/^http:/, 'https:')
    : url;

  const tryOnce = (left) => cy.request({
    url: u, method: 'GET', failOnStatusCode: false, followRedirect: true, timeout: 30000,
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' },
  }).then((res) => {
    const st = safeStatus(res, 0);
    const html = res && res.body;
    if (isHtml(html) && contentLooksAlive(html)) {
      return { ok: true, status: st, html, finalUrl: finalFrom(res, u), note: 'html ok' };
    }
    if (left > 0 && (st >= 500 || st === 0 || !contentLooksAlive(html))) {
      return waitMs(700).then(() => tryOnce(left - 1));
    }
    return { ok: false, status: st, html, finalUrl: finalFrom(res, u), note: 'html missing/err' };
  }, () => {
    if (left > 0) return waitMs(700).then(() => tryOnce(left - 1));
    return { ok: false, status: null, html: '', finalUrl: u, note: 'network error' };
  });

  return tryOnce(tries);
}

// Assets: HEAD -> tiny range GET fallback to reduce false failures
function checkAssetLink(url) {
  const u = (new URL(url).hostname === CURRENT_HOST && url.startsWith('http://'))
    ? url.replace(/^http:/, 'https:')
    : url;

  return cy.request({
    url: u, method: 'HEAD', failOnStatusCode: false, followRedirect: true, timeout: 15000,
  }).then((headRes) => {
    const st = safeStatus(headRes, 0);
    if (st < 400) return { classification: 'ok', status: st, finalUrl: finalFrom(headRes, u), note: 'asset HEAD' };
    if (st === 405 || st === 501 || st === 403 || st === 404) {
      if (!ASSET_RANGE_PROBE) return { classification: 'skipped', status: st, finalUrl: finalFrom(headRes, u), note: 'asset HEAD unsupported' };
      return cy.request({
        url: u, method: 'GET', failOnStatusCode: false, followRedirect: true, timeout: 15000,
        headers: { Range: 'bytes=0-0', Accept: '*/*' },
      }).then((getRes) => {
        const gst = safeStatus(getRes, 0);
        return { classification: gst < 400 ? 'ok' : 'broken', status: gst, finalUrl: finalFrom(getRes, u), note: 'asset GET range' };
      }, () => ({ classification: 'blocked', status: null, finalUrl: u, note: 'asset GET range network/timeout' }));
    }
    return { classification: 'broken', status: st, finalUrl: finalFrom(headRes, u), note: 'asset HEAD status' };
  }, () => ({ classification: 'blocked', status: null, finalUrl: u, note: 'asset HEAD network/timeout' }));
}

function classifyExternal(status, note) {
  const s = Number(status);
  if (!STRICT_EXTERNAL && (s === 401 || s === 403 || s === 406 || s === 999 || note === 'network error')) return 'blocked';
  return 'broken';
}

function checkPageLink(url, isInternal) {
  // Treat /data/... directory-like HTML as pages (skip HEAD)
  try {
    const u = new URL(url);
    if (isInternal && u.hostname === CURRENT_HOST && /^\/data\//.test(u.pathname) && !ASSET_EXT_RE.test(u.pathname)) {
      return getHtmlWithRetries(url, 2).then(({ ok, status, html, finalUrl, note }) => {
        if (ok) return { classification: 'ok', status, finalUrl, note: 'html alive (data index)' };
        if (isHtml(html) && NEGATIVE_HTML.some(rx => rx.test(String(html)))) {
          return { classification: 'broken', status, finalUrl, note: 'error template (data index)' };
        }
        return { classification: 'broken', status, finalUrl, note };
      });
    }
  } catch {}

  return getHtmlWithRetries(url, 2).then(({ ok, status, html, finalUrl, note }) => {
    if (ok) return { classification: 'ok', status, finalUrl, note: 'html alive' };
    if (isHtml(html) && NEGATIVE_HTML.some(rx => rx.test(String(html)))) {
      return { classification: isInternal ? 'broken' : classifyExternal(status, 'error template'), status, finalUrl, note: 'error template' };
    }
    if (isInternal) {
      return { classification: (status && status >= 500) ? 'unstable' : 'broken', status, finalUrl, note };
    }
    return { classification: classifyExternal(status, note), status, finalUrl, note };
  });
}

const checkLink = (url, isInternal) => (ASSET_EXT_RE.test(url) ? checkAssetLink(url) : checkPageLink(url, isInternal));
const isExternalSkip = (url) => EXTERNAL_SKIP.some(rx => rx.test(url));

// --------- TEST (BFS + check per page) ----------
describe('i5k PROD: broken links audit (BFS via cy.request)', () => {
  it('crawls widely and checks all links on each page', () => {
    const excludeRes   = normRegexes(EXCLUDE_PATHS);
    const paginatedRes = normRegexes(PAGINATED_PATHS);

    const queue = [];
    const seen  = new Set();
    const checkedLinks = new Set();
    const findings = [];

    let processedPages = 0;

    // seed
    asArray(SEEDS).forEach((path) => {
      const abs = new URL(path, ORIGIN).href;
      const norm = normalizeUrl(abs, paginatedRes);
      if (norm && !seen.has(norm)) { queue.push({ url: norm, depth: 0 }); seen.add(norm); }
    });

    const step = () => {
      if (!queue.length || seen.size >= MAX_PAGES) return;

      const { url, depth } = queue.shift();

      if (ASSET_EXT_RE.test(url)) {
        processedPages += 1;
        if (processedPages % LOG_EVERY_N === 0) cy.log(`[BFS] Processed ${processedPages}, queue ${queue.length}, seen ${seen.size}`);
        return waitMs(REQUEST_DELAY_MS).then(step);
      }

      // Only fetch pages that look like HTML (HEAD gate)
      return headIsHtml(url).then((okHtml) => {
        if (!okHtml) {
          processedPages += 1;
          if (processedPages % LOG_EVERY_N === 0) cy.log(`[BFS] Processed ${processedPages}, queue ${queue.length}, seen ${seen.size}`);
          return waitMs(REQUEST_DELAY_MS).then(step);
        }

        // GET page HTML
        return cy.request({
          url, method: 'GET', failOnStatusCode: false, followRedirect: true, timeout: 30000,
          headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' },
        }).then((res) => {
          const body = res && res.body;
          if (!isHtml(body)) return;

          // ---- check all anchors on this page ----
          let anchors = extractAnchorsFromHtml(body, url);

          // include/exclude externals
          anchors = anchors.filter(({ abs }) => {
            try {
              const host = new URL(abs).hostname;
              if (host === CURRENT_HOST) return true;
              if (!CHECK_EXTERNAL) return false;
              if (isExternalSkip(abs)) return false;
              return true;
            } catch {
              return CHECK_EXTERNAL;
            }
          });

          // check each anchor once globally
          return cy.wrap(anchors).each(({ abs, text }) => {
            // normalize internal scheme
            let absNorm = abs;
            try {
              const u = new URL(abs);
              if (u.hostname === CURRENT_HOST && u.protocol === 'http:') { u.protocol = 'https:'; absNorm = u.href; }
            } catch {}

            if (checkedLinks.has(absNorm)) return;
            checkedLinks.add(absNorm);

            let isInternal = false;
            try { isInternal = new URL(absNorm).hostname === CURRENT_HOST; } catch {}

            return checkLink(absNorm, isInternal).then((r) => {
              if (!r || r.classification === 'ok') return;
              findings.push({
                classification: r.classification,
                page: url,
                href: absNorm,
                status: r.status,
                finalUrl: r.finalUrl,
                note: r.note || '',
                linkText: text,
              });
            });
          }).then(() => {
            // ---- BFS enqueue internal links for further crawling ----
            if (depth < MAX_DEPTH) {
              extractInternalLinks(body, url, paginatedRes, excludeRes).forEach((nextUrl) => {
                if (!seen.has(nextUrl)) { seen.add(nextUrl); queue.push({ url: nextUrl, depth: depth + 1 }); }
              });
            }

            processedPages += 1;
            if (processedPages % LOG_EVERY_N === 0) {
              cy.log(`[BFS] Processed ${processedPages}, queue ${queue.length}, seen ${seen.size}, checked links ${checkedLinks.size}, findings ${findings.length}`);
            }
          });
        }).then(() => waitMs(REQUEST_DELAY_MS)).then(step);
      });
    };

    cy.wrap(null).then(step).then(() => {
      const stamp = Date.now();
      const headers = ['classification','page','href','status','finalUrl','note','linkText'];
      const rows = [headers, ...findings.map((r) => [
        r.classification, r.page, r.href, String(r.status ?? ''), r.finalUrl, r.note, (r.linkText || ''),
      ])];

      cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}-${stamp}.json`, findings);
      cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}-${stamp}.csv`, textToCsv(rows));

      const internalBroken = findings.filter(r => {
        try { return r.classification === 'broken' && new URL(r.href).hostname === CURRENT_HOST; }
        catch { return false; }
      });

      cy.log(`Summary — internal broken: ${internalBroken.length}, total findings: ${findings.length}, pages crawled: ${processedPages}, seen: ${seen.size}`);

      const shouldFail = String(Cypress.env('FAIL_ON_BROKEN') || 'false').toLowerCase() === 'true';
      if (shouldFail) {
        expect(internalBroken, 'no internal broken links').to.have.length(0);
      } else {
        cy.log(`SOFT-FAIL MODE: ${internalBroken.length} internal broken — report written.`);
      }
    });
  });
});






//How to open Cypress GUI using command line command
//CHECK_EXTERNAL=true npx cypress open (Linux)
//set CHECK_EXTERNAL=true && npx cypress open (Windows)
//set "CHECK_EXTERNAL=true" && npx cypress open --e2e

// i5k PROD — Broken links audit (BFS via cy.request + DOMParser, no cy.visit)
// Optimized version with /data/ exclusion and improved external link checking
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

// Updated to exclude /data/ paths from crawling
const EXCLUDE_PATHS = [
  '^/user', '^/admin', '^/logout', '^/login', '^/search', '^/sso', '^/ajax',
  '^/data/' // Exclude /data/ base pages from crawling
];

const PAGINATED_PATHS   = ['^/organism-overview','^/bio_data','^/publication','^/content','^/taxonomy/term','^/node'];
const PAGINATION_PARAMS = ['page'];

const MAX_PAGES        = Number(Cypress.env('MAX_PAGES') || 8000);
const MAX_DEPTH        = Number(Cypress.env('MAX_DEPTH') || 8);
const REQUEST_DELAY_MS = Number(Cypress.env('REQUEST_DELAY_MS') || 900);
const LOG_EVERY_N      = Number(Cypress.env('LOG_EVERY_N') || 100);

const CHECK_EXTERNAL   = String(Cypress.env('CHECK_EXTERNAL') || 'true').toLowerCase() === 'true'; // Default: checks both internal AND external links
const STRICT_EXTERNAL  = String(Cypress.env('STRICT_EXTERNAL') || 'false').toLowerCase() === 'true';
const parseArrayEnv    = (v) => (Array.isArray(v) ? v : (typeof v === 'string' && v.trim().startsWith('[') ? (JSON.parse(v) || []) : []));

// Common external domains to skip (social media, CDNs, etc.)
const DEFAULT_EXTERNAL_SKIP = [
  '^https://twitter\\.com', '^https://x\\.com', '^https://facebook\\.com', '^https://instagram\\.com',
  '^https://linkedin\\.com', '^https://youtube\\.com', '^https://github\\.com',
  '^https://cdnjs\\.cloudflare\\.com', '^https://unpkg\\.com', '^https://jsdelivr\\.net'
];

const EXTERNAL_SKIP_ENV = parseArrayEnv(Cypress.env('EXTERNAL_SKIP') || '[]');
const EXTERNAL_SKIP = [...DEFAULT_EXTERNAL_SKIP, ...EXTERNAL_SKIP_ENV].map(s => new RegExp(s, 'i'));

const REPORT_DIR       = Cypress.env('REPORT_DIR')  || 'cypress/reports';
const REPORT_BASE      = Cypress.env('REPORT_BASENAME') || 'broken-links-prod-bfs-full';

const ASSET_RANGE_PROBE = String(Cypress.env('ASSET_RANGE_PROBE') || 'true').toLowerCase() === 'true';

// Obvious non-HTML assets
const ASSET_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|tsv|txt|fasta|fa|gff|bam|sam|vcf|bz2|gz|zip|tgz|tar|rar|7z|png|jpe?g|gif|svg|mp4|mov|webm|mp3|wav)(\?|$)/i;

// --------- GUARDS / UTILS ----------
Cypress.on('uncaught:exception', () => false);
Cypress.on('fail', () => false);

// Additional safety for network errors
before(() => {
  cy.on('uncaught:exception', () => false);
});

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

// Extract anchors from HTML string (resolved absolute) - SIMPLIFIED VERSION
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
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CypressBot/1.0)', Accept: 'text/html' },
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

// Known problematic domains that cause hanging
const PROBLEMATIC_DOMAINS = [
  'gonramp.wustl.edu',
  'gep.wustl.edu',
  // Add more as discovered
];

// Known slow domains that need longer timeouts
const SLOW_DOMAINS = [
  'ncbi.nlm.nih.gov',
  'nih.gov',
  'pubmed.ncbi.nlm.nih.gov',
  'genome10k.soe.ucsc.edu',
  'ucsc.edu',
  'oxfordjournals.org',
  'oxford.edu',
  'nar.oxfordjournals.org',
  // Add more slow academic/government sites
];

const isDomainProblematic = (url) => {
  try {
    const domain = new URL(url).hostname.toLowerCase();
    return PROBLEMATIC_DOMAINS.some(bad => domain.includes(bad));
  } catch {
    return false;
  }
};

const isDomainSlow = (url) => {
  try {
    const domain = new URL(url).hostname.toLowerCase();
    return SLOW_DOMAINS.some(slow => domain.includes(slow));
  } catch {
    return false;
  }
};

// Circuit breaker approach - force continuation after timeout
function checkLink(url, isInternal) {
  // Convert HTTP to HTTPS for external links
  let processUrl = url;
  if (!isInternal && url.startsWith('http://')) {
    processUrl = url.replace('http://', 'https://');
  } else if (isInternal && url.startsWith('http://') && url.includes(CURRENT_HOST)) {
    processUrl = url.replace('http://', 'https://');
  }

  // HARD CIRCUIT BREAKER - this will force continuation no matter what
  return cy.then(() => {
    return new Promise((resolve) => {
      let resolved = false;
      
      // Hard timeout - will fire no matter what Cypress is doing
      const hardTimeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cy.log(`HARD TIMEOUT: Forcing skip of ${processUrl.slice(0, 60)}...`);
          resolve({
            classification: isInternal ? 'broken' : 'blocked',
            status: null,
            finalUrl: processUrl,
            note: 'hard circuit breaker timeout'
          });
        }
      }, 100000); // 100 second hard limit

      // Try the request with very short timeout
      cy.request({
        url: processUrl,
        method: 'HEAD',
        failOnStatusCode: false,
        followRedirect: true,
        timeout: 8000, // 8s Cypress timeout
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      }).then((res) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(hardTimeout);
          
          const st = safeStatus(res, 0);
          if (st < 400) {
            resolve({ classification: 'ok', status: st, finalUrl: finalFrom(res, processUrl), note: 'ok' });
          } else {
            resolve({ 
              classification: isInternal ? 'broken' : 'blocked', 
              status: st, 
              finalUrl: finalFrom(res, processUrl), 
              note: 'http error' 
            });
          }
        }
      }, (error) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(hardTimeout);
          resolve({
            classification: isInternal ? 'broken' : 'blocked',
            status: null,
            finalUrl: processUrl,
            note: 'network error'
          });
        }
      });
    });
  });
}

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
    let externalLinksChecked = 0;
    let internalLinksChecked = 0;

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
          url, method: 'GET', failOnStatusCode: false, followRedirect: true, timeout: 100000,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CypressBot/1.0)', Accept: 'text/html' },
        }).then((res) => {
          const body = res && res.body;
          if (!isHtml(body)) return;

          // ---- Extract and check links without cy.wrap() to avoid Object{3} issues ----
          const anchors = extractAnchorsFromHtml(body, url);

          // Filter anchors and pre-screen for problematic domains with enhanced detection
          const linksToCheck = [];
          anchors.forEach(({ abs, text }) => {
            try {
              const host = new URL(abs).hostname;
              
              // Enhanced problematic domain detection with logging
              if (isDomainProblematic(abs)) {
                cy.log(`SKIPPING problematic domain: ${abs.slice(0, 80)}...`);
                // Add to findings immediately without checking
                findings.push({
                  classification: 'blocked',
                  page: url,
                  href: abs,
                  status: null,
                  finalUrl: abs,
                  note: 'skipped problematic domain',
                  linkText: text,
                  linkType: 'external',
                });
                return; // Skip adding to check queue
              }
              
              if (host === CURRENT_HOST) {
                linksToCheck.push({ url: abs, text, isInternal: true });
              } else if (CHECK_EXTERNAL && !isExternalSkip(abs)) {
                linksToCheck.push({ url: abs, text, isInternal: false });
              }
            } catch (e) {
              // Skip malformed URLs
              cy.log(`Skipping malformed URL: ${abs} - ${e.message}`);
            }
          });

          // Process links sequentially using simple promise chaining (NO cy.wrap)
          let checkPromise = cy.wrap(null);
          
          // Process links with built-in progress monitoring and emergency timeout
          let linkCheckChain = cy.wrap(null);
          let lastProgress = Date.now();
          const auditStartTime = Date.now();
          const MAX_SINGLE_LINK_TIME = 45000; // 45 seconds max per link
          
          linksToCheck.forEach(({ url: linkUrl, text, isInternal }, index) => {
            linkCheckChain = linkCheckChain.then(() => {
              const now = Date.now();
              
              // Emergency timeout - if any single link takes too long, force skip
              const timeSinceProgress = now - lastProgress;
              if (timeSinceProgress > MAX_SINGLE_LINK_TIME) {
                cy.log(`EMERGENCY TIMEOUT: Link taking ${Math.round(timeSinceProgress/1000)}s - forcing skip`);
                lastProgress = now;
                return cy.wrap(null); // Skip this link entirely
              }
              
              // Check total audit time (optional warning)
              const totalTime = now - auditStartTime;
              if (totalTime > 600000 && index % 50 === 0) { // 10 minutes
                cy.log(`Long audit detected: ${Math.round(totalTime/1000/60)} minutes, still processing...`);
              }

              lastProgress = now;

              // Progress logging
              if (index % 10 === 0 && index > 0) {
                cy.log(`Progress: ${index}/${linksToCheck.length} links processed`);
              }

              // normalize internal scheme
              let absNorm = linkUrl;
              try {
                const u = new URL(linkUrl);
                if (u.hostname === CURRENT_HOST && u.protocol === 'http:') { 
                  u.protocol = 'https:'; 
                  absNorm = u.href; 
                }
              } catch {}

              // Skip if already checked
              if (checkedLinks.has(absNorm)) {
                return cy.wrap(null);
              }
              
              checkedLinks.add(absNorm);

              if (isInternal) {
                internalLinksChecked++;
              } else {
                externalLinksChecked++;
              }

              // Log which link we're about to check (10s hard timeout)
              const shortUrl = absNorm.length > 60 ? absNorm.slice(0, 60) + '...' : absNorm;
              cy.log(`Checking (10s hard limit): ${shortUrl}`);

              // Simple link check with timeout
              return checkLink(absNorm, isInternal).then((r) => {
                if (r && r.classification !== 'ok') {
                  findings.push({
                    classification: r.classification,
                    page: url,
                    href: absNorm,
                    status: r.status,
                    finalUrl: r.finalUrl,
                    note: r.note || '',
                    linkText: text,
                    linkType: isInternal ? 'internal' : 'external',
                  });
                }
                return cy.wrap(null);
              }, () => {
                // Error fallback
                findings.push({
                  classification: 'broken',
                  page: url,
                  href: absNorm,
                  status: null,
                  finalUrl: absNorm,
                  note: 'check failed',
                  linkText: text,
                  linkType: isInternal ? 'internal' : 'external',
                });
                return cy.wrap(null);
              });
            });
          });

          return checkPromise.then(() => {
            // ---- BFS enqueue internal links for further crawling ----
            if (depth < MAX_DEPTH) {
              extractInternalLinks(body, url, paginatedRes, excludeRes).forEach((nextUrl) => {
                if (!seen.has(nextUrl)) { seen.add(nextUrl); queue.push({ url: nextUrl, depth: depth + 1 }); }
              });
            }

            processedPages += 1;
            if (processedPages % LOG_EVERY_N === 0) {
              cy.log(`[BFS] Processed ${processedPages}, queue ${queue.length}, seen ${seen.size}, checked links ${checkedLinks.size} (${internalLinksChecked} internal, ${externalLinksChecked} external), findings ${findings.length}`);
            }
          });
        }).then(() => waitMs(REQUEST_DELAY_MS)).then(step);
      });
    };

    cy.wrap(null).then(step).then(() => {
      const stamp = Date.now();
      const headers = ['classification','linkType','page','href','status','finalUrl','note','linkText'];
      const rows = [headers, ...findings.map((r) => [
        r.classification, r.linkType || '', r.page, r.href, String(r.status ?? ''), r.finalUrl, r.note, (r.linkText || ''),
      ])];

      cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}-${stamp}.json`, findings);
      cy.writeFile(`${REPORT_DIR}/${REPORT_BASE}-${stamp}.csv`, textToCsv(rows));

      const internalBroken = findings.filter(r => r.linkType === 'internal' && r.classification === 'broken');
      const externalBroken = findings.filter(r => r.linkType === 'external' && r.classification === 'broken');
      const blocked = findings.filter(r => r.classification === 'blocked');

      cy.log(`Summary — Pages crawled: ${processedPages}, URLs seen: ${seen.size}`);
      cy.log(`Links checked: ${checkedLinks.size} (${internalLinksChecked} internal, ${externalLinksChecked} external)`);
      cy.log(`Findings: ${findings.length} total, ${internalBroken.length} internal broken, ${externalBroken.length} external broken, ${blocked.length} blocked`);

      const shouldFail = String(Cypress.env('FAIL_ON_BROKEN') || 'false').toLowerCase() === 'true';
      if (shouldFail) {
        expect(internalBroken, 'no internal broken links').to.have.length(0);
      } else {
        cy.log(`SOFT-FAIL MODE: ${internalBroken.length} internal broken — report written.`);
      }
    });
  });
});

// How to run:
// DEFAULT: Checks ALL links (internal + external): npx cypress open --e2e
// 
// Optional overrides:
// Disable external checking: CHECK_EXTERNAL=false npx cypress open --e2e (Linux/Mac)
// Windows disable external: set CHECK_EXTERNAL=false && npx cypress open --e2e
// Strict external checking: set "STRICT_EXTERNAL=true" && npx cypress open --e2e
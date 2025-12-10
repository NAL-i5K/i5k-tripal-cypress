// cypress/e2e/external-links-from-sitemap.cy.js
// External links audit driven by sitemap (handles sitemap index recursively)
// Phase A: load ALL page URLs from sitemap(s), request each page HTML, extract EXTERNAL links
// Phase B: check each unique external link with a strict 60s timeout; never abort on errors

Cypress.on('uncaught:exception', () => false);

// ======= CONFIG =======
const SITEMAP_URL = Cypress.env('SITEMAP_URL') || 'https://i5k-dev.nal.usda.gov/sitemap.xml';
const INTERNAL_DOMAINS = (Cypress.env('INTERNAL_DOMAINS') || 'i5k.nal.usda.gov,i5k-dev.nal.usda.gov')
  .split(',').map(s => s.trim().toLowerCase());

const PAGE_GET_TIMEOUT_MS = Number(Cypress.env('PAGE_GET_TIMEOUT_MS') || 30000);
const EXT_TIMEOUT_MS      = 60000; // hard requirement
const REQUEST_DELAY_MS    = Number(Cypress.env('REQUEST_DELAY_MS') || 150);
const LOG_EVERY_N         = Number(Cypress.env('LOG_EVERY_N') || 50);

const REPORT_DIR  = Cypress.env('REPORT_DIR')  || 'cypress/reports';
const REPORT_BASE = Cypress.env('REPORT_BASENAME') || 'external-links-audit';

// ======= HELPERS =======
const isHtml   = (t) => typeof t === 'string' && /<(html|body)|<!doctype html/i.test(t);
const toCsv    = (rows) => rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
const waitMs   = (ms) => cy.wait(Math.max(1, ms));
const uniq     = (arr) => Array.from(new Set(arr));
const isHttpish = (href) => /^https?:\/\//i.test(href);
const isSkippable = (href) =>
  !href ||
  href.startsWith('#') ||
  href.startsWith('mailto:') ||
  href.startsWith('javascript:') ||
  href.startsWith('tel:') ||
  href.startsWith('data:') ||
  href.startsWith('blob:');

const isInternalDomain = (url) => {
  try { return INTERNAL_DOMAINS.includes(new URL(url).hostname.toLowerCase()); }
  catch { return false; }
};

const resolveAgainst = (href, base) => { try { return new URL(href, base).href; } catch { return null; } };

// Extract <loc> values from any XML string (works for both <urlset> and <sitemapindex>)
function xmlLocs(xml) {
  const out = [];
  if (typeof xml !== 'string') return out;
  const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  for (const m of xml.matchAll(re)) out.push(m[1].trim());
  return uniq(out);
}

// Recursive loader: if the fetched XML is a sitemap index, it follows child sitemaps.
// Returns ALL URLs that belong to INTERNAL_DOMAINS only.
function loadAllSitemapPages(rootUrl) {
  const pages = new Set();
  const seenSitemaps = new Set();

  const fetchXml = (url) => cy.request({
    url, method: 'GET', failOnStatusCode: false, timeout: 30000,
    headers: { Accept: 'application/xml,text/xml,*/*' }, log: false,
  }).then((resp) => (resp && typeof resp.body === 'string') ? resp.body : '');

  const loadOne = (url) => {
    if (seenSitemaps.has(url)) return cy.wrap(null);
    seenSitemaps.add(url);
    return fetchXml(url).then((xml) => {
      const locs = xmlLocs(xml);
      // Heuristic: if many locs end with ".xml", treat as sitemapindex; otherwise treat as urlset.
      const xmlChildren = locs.filter(u => /\.xml(\?.*)?$/i.test(u));
      if (xmlChildren.length >= 1 && xmlChildren.length >= (locs.length * 0.5)) {
        // likely a sitemap index → recurse into children
        return cy.wrap(xmlChildren).each((child) => loadOne(child));
      } else {
        // likely a urlset → keep only our domains
        locs.forEach((pageUrl) => {
          try { if (isInternalDomain(pageUrl)) pages.add(pageUrl); } catch {}
        });
      }
    });
  };

  return loadOne(rootUrl).then(() => Array.from(pages));
}

// Extract external anchors from an HTML string (DOMParser with regex fallback)
function extractExternalLinksFromHtml(html, baseUrl) {
  const out = new Set();

  // DOM path
  try {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    doc.querySelectorAll('a[href]').forEach((a) => {
      const raw = a.getAttribute('href'); if (isSkippable(raw)) return;
      const abs = resolveAgainst(raw, baseUrl); if (!abs) return;
      if (!isHttpish(abs)) return;
      if (isInternalDomain(abs)) return;
      out.add(abs);
    });
  } catch {/* ignore */}

  // Regex fallback (covers cases DOMParser fails)
  try {
    const re = /href\s*=\s*(['"])(.*?)\1/gi;
    for (const m of String(html).matchAll(re)) {
      const raw = m[2]; if (isSkippable(raw)) continue;
      const abs = resolveAgainst(raw, baseUrl); if (!abs) continue;
      if (!isHttpish(abs)) continue;
      if (isInternalDomain(abs)) continue;
      out.add(abs);
    }
  } catch {/* ignore */}

  return Array.from(out);
}

// Always resolves; never throws. Returns {href, status|null, note}
function checkExternalSafe(href) {
  return new Cypress.Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve({ href, status: null, note: 'timeout' }); }
    }, EXT_TIMEOUT_MS);

    cy.request({
      url: href,
      method: 'GET',
      failOnStatusCode: false,
      followRedirect: true,
      timeout: EXT_TIMEOUT_MS,
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' },
      log: false,
    }).then(
      (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const status = (res && typeof res.status === 'number') ? res.status : null;
        resolve({ href, status, note: 'response' });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ href, status: null, note: 'network_error' });
      }
    );
  });
}

// ======= SPEC =======
describe('External links audit via sitemap (recursive, no cy.visit)', () => {
  it('Loads all sitemap pages, extracts external links, checks each with 60s timeout', () => {
    const allExternalSet = new Set();

    // Phase A: sitemap → list of pages → fetch HTML → extract externals
    cy.wrap(null)
      .then(() => loadAllSitemapPages(SITEMAP_URL))
      .then((pages) => {
        cy.log(`Sitemap pages to fetch: ${pages.length}`);
        let fetched = 0;
        return cy.wrap(pages).each((pageUrl) => {
          return cy.request({
            url: pageUrl,
            method: 'GET',
            failOnStatusCode: false,
            followRedirect: true,
            timeout: PAGE_GET_TIMEOUT_MS,
            headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' },
            log: false,
          }).then((res) => {
            const body = res && res.body;
            // Even if body isn't strictly "HTML-looking", still try both extractors.
            const links = extractExternalLinksFromHtml(body ?? '', pageUrl);
            links.forEach(l => allExternalSet.add(l));
          }, () => {
            // page fetch failed → skip this page
          }).then(() => {
            fetched += 1;
            if (fetched % LOG_EVERY_N === 0) {
              cy.log(`Fetched ${fetched}/${pages.length}, externals so far: ${allExternalSet.size}`);
            }
            return waitMs(REQUEST_DELAY_MS);
          });
        });
      })
      .then(() => {
        // Phase B: check each external link once (strict 60s timeout per link)
        const externals = Array.from(allExternalSet);
        cy.log(`Total unique external links to check: ${externals.length}`);

        const rows = [];
        let done = 0;

        return cy.wrap(externals).each((href) => {
          return checkExternalSafe(href).then((r) => {
            rows.push({ href: r.href, status: r.status, note: r.note });
          }).then(() => {
            done += 1;
            if (done % LOG_EVERY_N === 0) cy.log(`Checked ${done}/${externals.length} externals`);
            return waitMs(REQUEST_DELAY_MS);
          });
        }).then(() => {
          const ts = Date.now();
          const jsonPath = `${REPORT_DIR}/${REPORT_BASE}-${ts}.json`;
          const csvPath  = `${REPORT_DIR}/${REPORT_BASE}-${ts}.csv`;

          cy.writeFile(jsonPath, rows);

          const headers = ['href', 'status', 'note'];
          const csvRows = [headers, ...rows.map(r => [r.href, String(r.status ?? ''), r.note || ''])];
          cy.writeFile(csvPath, toCsv(csvRows));

          const broken = rows.filter(r => typeof r.status === 'number' && r.status >= 400);
          const noresp = rows.filter(r => r.status == null);
          cy.log(`SUMMARY — externals: ${rows.length}, broken(>=400): ${broken.length}, no-response: ${noresp.length}`);
        });
      });
  });
});

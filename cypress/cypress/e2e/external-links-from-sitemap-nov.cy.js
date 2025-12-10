// External broken links checker using cy.visit()
// Visits all pages from sitemap, checks only external HTTP(S) links.
// Robust to page JS errors and external timeouts (60s cap).

Cypress.on('uncaught:exception', () => false);

// ======== CONFIG ========
const SITEMAP_URL = Cypress.env('SITEMAP_URL') || 'https://i5k-dev.nal.usda.gov/sitemap.xml';
// Treat both dev/prod as internal
const INTERNAL_DOMAINS = (Cypress.env('INTERNAL_DOMAINS') || 'i5k.nal.usda.gov,i5k-dev.nal.usda.gov')
  .split(',').map(s => s.trim().toLowerCase());

const EXT_TIMEOUT_MS   = Number(Cypress.env('EXT_TIMEOUT_MS')   || 60000); // 60s hard cap
const PAGE_VISIT_MS    = Number(Cypress.env('PAGE_VISIT_MS')    || 30000);
const GET_HTML_MS      = Number(Cypress.env('GET_HTML_MS')      || 10000);
const LOG_EVERY_N      = Number(Cypress.env('LOG_EVERY_N')      || 25);
const REPORT_DIR       = Cypress.env('REPORT_DIR')              || 'cypress/reports';
const REPORT_BASE      = Cypress.env('REPORT_BASENAME')         || 'broken-external-links';
const FAIL_ON_BROKEN   = String(Cypress.env('FAIL_ON_BROKEN') || 'false').toLowerCase() === 'true';

// ======== HELPERS ========
const isSkippableLink = (href) =>
  !href ||
  href.startsWith('#') ||
  href.startsWith('mailto:') ||
  href.startsWith('javascript:') ||
  href.startsWith('tel:') ||
  href.startsWith('data:') ||
  href.startsWith('blob:');

const isHttpish = (href) => /^https?:\/\//i.test(href);

const isInternalDomain = (url) => {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return INTERNAL_DOMAINS.includes(hostname);
  } catch { return false; }
};

const xmlLocs = (xml) => {
  const out = [];
  const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  for (const m of xml.matchAll(re)) out.push(m[1].trim());
  return Array.from(new Set(out));
};

const toCsv = (rows) =>
  rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

// Safe external HTTP GET that NEVER aborts the test.
// Always resolves with { href, status|null, note: 'response'|'timeout'|'network_error' }
function checkExternalSafe(href) {
  return new Cypress.Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ href, status: null, note: 'timeout' });
      }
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

describe('External Broken Links Audit - All Sitemap Pages', () => {
  let allFindings = [];
  let checkedLinks = new Set();

  beforeEach(() => {
    cy.viewport(1280, 1000);
  });

  it('Visit every sitemap page and check external links (HTTP status or timeout)', () => {
    // 1) Load sitemap
    cy.request({
      url: SITEMAP_URL,
      method: 'GET',
      failOnStatusCode: false,
      timeout: 30000,
      headers: { Accept: 'application/xml,text/xml,*/*' },
    }).then((resp) => {
      const xml = (resp && typeof resp.body === 'string') ? resp.body : '';
      const allUrls = xmlLocs(xml);

      const ourPages = allUrls.filter(u => {
        try { return isInternalDomain(u); } catch { return false; }
      });

      cy.log(`Pages to visit from sitemap: ${ourPages.length}`);
      let pagesDone = 0;

      // 2) For each page → visit → collect external links → check them
      return cy.wrap(ourPages).each((pageUrl, idx) => {
        cy.visit(pageUrl, { failOnStatusCode: false, timeout: PAGE_VISIT_MS }).then(() => {
          // Collect all anchors in a single pass to avoid live DOM mutation during requests
          return cy.get('a[href]', { timeout: GET_HTML_MS }).then(($links) => {
            const items = [];
            $links.each((_, el) => {
              const $a = Cypress.$(el);
              const href = $a.prop('href');  // absolute url
              if (isSkippableLink(href)) return;
              if (!isHttpish(href)) return;  // only http/https
              if (isInternalDomain(href)) return; // externals only
              if (checkedLinks.has(href)) return; // global de-dupe

              checkedLinks.add(href);
              const text = ($a.text() || '').trim().replace(/\s+/g, ' ').slice(0, 160);
              items.push({ href, text });
            });

            if (!items.length) return;

            // Check each external link; IMPORTANT: return the chain so Cypress waits.
            return cy.wrap(items).each(({ href, text }) => {
              // Return the promise/chain so .each waits properly
              return checkExternalSafe(href).then((r) => {
                // r.status can be null (timeout / network_error)
                const row = {
                  page: pageUrl,
                  href,
                  status: r.status,
                  note: r.note,     // 'response' | 'timeout' | 'network_error'
                  linkText: text,
                };
                // Flag broken only when we actually got a response >= 400
                if (typeof r.status === 'number' && r.status >= 400) {
                  cy.log(`BROKEN: ${href} (${r.status})`);
                } else if (r.status == null) {
                  cy.log(`NO RESPONSE: ${href} (${r.note})`);
                }
                allFindings.push(row);
              });
            });
          });
        }, () => {
          // Page visit itself failed — record and continue
          allFindings.push({
            page: pageUrl, href: '', status: null, note: 'page_visit_error', linkText: ''
          });
        }).then(() => {
          pagesDone += 1;
          if (pagesDone % LOG_EVERY_N === 0) {
            cy.log(`Progress: ${pagesDone}/${ourPages.length} pages, ${checkedLinks.size} unique external links checked, ${allFindings.length} rows`);
          }
        });
      });
    }).then(() => {
      // 3) Write report
      const ts = Date.now();
      const jsonPath = `${REPORT_DIR}/${REPORT_BASE}-${ts}.json`;
      const csvPath  = `${REPORT_DIR}/${REPORT_BASE}-${ts}.csv`;

      cy.writeFile(jsonPath, allFindings);

      const headers = ['page','href','status','note','linkText'];
      const rows = [headers, ...allFindings.map(r => [
        r.page, r.href, String(r.status ?? ''), r.note || '', r.linkText || ''
      ])];
      cy.writeFile(csvPath, toCsv(rows));

      // 4) Optional hard fail on broken responses (>=400)
      const broken = allFindings.filter(r => typeof r.status === 'number' && r.status >= 400);
      const noResp = allFindings.filter(r => r.status == null); // timeouts/network/page_visit_error

      cy.log(`Summary — unique external links: ${checkedLinks.size}, results: ${allFindings.length}, broken: ${broken.length}, no-response: ${noResp.length}`);
      if (FAIL_ON_BROKEN) {
        expect(broken, 'no broken external links').to.have.length(0);
      }
    });
  });
});

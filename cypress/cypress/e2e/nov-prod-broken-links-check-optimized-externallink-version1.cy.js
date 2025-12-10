// cypress/e2e/nov-prod-broken-links-check-optimized-externallink.cy.js
//
// 1. Read all URLs from sitemap.xml
// 2. For each sitemap page, fetch HTML via cy.request()
// 3. Extract all <a href="..."> links on that page
// 4. Keep ONLY external-domain links (not i5k / i5k-dev)
// 5. For each unique external link, issue cy.request() with 60s timeout
// 6. Save JSON + CSV with page(s), link text(s), status, finalUrl, error.
//
// Run example:
//   npx cypress open --e2e
//   (or npx cypress run --spec cypress/e2e/nov-prod-broken-links-check-optimized-externallink.cy.js)

Cypress.on('uncaught:exception', () => false);

describe('External links placed on all sitemap pages — collect + check', () => {
  const SITEMAP_URL = 'https://i5k-dev.nal.usda.gov/sitemap.xml';

  // Internal domains — everything else is external
  const INTERNAL_DOMAINS = ['i5k.nal.usda.gov', 'i5k-dev.nal.usda.gov'];

  const EXTERNAL_TIMEOUT_MS = 60000; // 60s per external link

  // href -> info object
  const externalMap = new Map(); // key: href, value: { href, pages:Set, linkTexts:Set, status, finalUrl, error }

  // ---------- helpers ----------

  const isSkippableHref = (href) =>
    !href ||
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('javascript:') ||
    href.startsWith('tel:');

  const isInternal = (url) => {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return INTERNAL_DOMAINS.includes(host);
    } catch {
      return false;
    }
  };

  const parseSitemapUrls = (xml) => {
    const urls = [];
    const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const u = m[1].trim();
      if (u) urls.push(u);
    }
    return [...new Set(urls)];
  };

  const textToCsv = (rows) =>
    rows
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');

  const extractFinalUrl = (res, fallback) => {
    if (!res || !Array.isArray(res.redirects) || !res.redirects.length) return fallback;
    const last = String(res.redirects[res.redirects.length - 1] || '');
    const m = /^(?:\d{3}:\s*)?.*?\s->\s(.*)$/.exec(last);
    return m ? m[1] : fallback;
  };

  beforeEach(() => {
    cy.viewport(1280, 1000);
  });

  it('collects and checks all external links appearing on all sitemap pages', () => {
    // 1) Fetch sitemap XML
    cy.request({
      url: SITEMAP_URL,
      method: 'GET',
      failOnStatusCode: false,
      timeout: 30000,
      headers: { Accept: 'application/xml,text/xml,*/*' },
    }).then((resp) => {
      const xml = typeof resp.body === 'string' ? resp.body : String(resp.body || '');
      const allUrls = parseSitemapUrls(xml);

      // Only pages on our internal domains
      const pageUrls = allUrls.filter((u) => {
        try {
          const host = new URL(u).hostname.toLowerCase();
          return INTERNAL_DOMAINS.includes(host);
        } catch {
          return false;
        }
      });

      cy.log(`Sitemap pages (internal): ${pageUrls.length}`);

      // 2) For each sitemap page: fetch HTML and collect external links
      return cy
        .wrap(pageUrls, { log: false })
        .each((pageUrl, idx) => {
          cy.log(`Page ${idx + 1}/${pageUrls.length}: ${pageUrl}`);

          return cy
            .request({
              url: pageUrl,
              method: 'GET',
              failOnStatusCode: false,
              followRedirect: true,
              timeout: 30000,
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                  '(KHTML, like Gecko) Chrome/120 Safari/537.36',
                Accept:
                  'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              },
            })
            .then((pageRes) => {
              const html =
                typeof pageRes.body === 'string'
                  ? pageRes.body
                  : String(pageRes.body || '');

              // If not HTML-ish, skip
              if (!/[<]html|<!doctype html/i.test(html)) return;

              const doc = new DOMParser().parseFromString(html, 'text/html');
              const anchors = Array.from(doc.querySelectorAll('a[href]'));

              anchors.forEach((node) => {
                const hrefRaw = node.getAttribute('href');
                if (isSkippableHref(hrefRaw)) return;

                // Resolve relative → absolute
                let abs;
                try {
                  abs = new URL(hrefRaw, pageUrl).href;
                } catch {
                  return;
                }

                // Ignore internal links — we only care about external
                if (isInternal(abs)) return;

                // Filter non-http/https (skip ftp:, etc.)
                if (!/^https?:/i.test(abs)) return;

                const linkText = (node.textContent || '').trim().slice(0, 200);

                if (!externalMap.has(abs)) {
                  externalMap.set(abs, {
                    href: abs,
                    pages: new Set(),
                    linkTexts: new Set(),
                    status: null,
                    finalUrl: null,
                    error: null,
                  });
                }
                const info = externalMap.get(abs);
                info.pages.add(pageUrl);
                if (linkText) info.linkTexts.add(linkText);
              });

              if ((idx + 1) % 50 === 0) {
                cy.log(
                  `Collect progress: ${idx + 1}/${pageUrls.length} pages, ` +
                    `${externalMap.size} unique external links collected`
                );
              }
            });
        })
        .then(() => {
          cy.log(
            `Finished collecting: ${externalMap.size} unique external links to check`
          );

          // 3) Now check each unique external link with cy.request (60s timeout)
          const externalList = Array.from(externalMap.values());

          return cy
            .wrap(externalList, { log: false })
            .each((info, idx) => {
              const href = info.href;
              cy.log(
                `Checking external ${idx + 1}/${externalList.length}: ${href}`
              );

              return cy
                .request({
                  url: href,
                  method: 'GET',
                  failOnStatusCode: false,
                  followRedirect: true,
                  timeout: EXTERNAL_TIMEOUT_MS,
                  headers: {
                    'User-Agent':
                      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                      '(KHTML, like Gecko) Chrome/120 Safari/537.36',
                    Accept:
                      'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                  },
                })
                .then((res) => {
                  const status =
                    typeof res.status === 'number' ? res.status : null;
                  info.status = status;
                  info.finalUrl = extractFinalUrl(res, href);
                  info.error = null;

                  if (status !== null && status >= 400) {
                    cy.log(`BROKEN/ERROR: ${href} (status ${status})`);
                  } else {
                    cy.log(`OK: ${href} (status ${status})`);
                  }
                });
              // Note: true network timeout here will hard-fail the test;
              // Cypress does not expose a safe "catch" for cy.request.
            })
            .then(() => {
              // 4) Write reports once all requests are done
              const stamp = Date.now();
              const jsonPath = `cypress/reports/external-links-checked-${stamp}.json`;
              const csvPath = `cypress/reports/external-links-checked-${stamp}.csv`;

              const allResults = Array.from(externalMap.values()).map((info) => ({
                href: info.href,
                status: info.status,
                finalUrl: info.finalUrl || '',
                error: info.error || '',
                pages: Array.from(info.pages),
                linkTexts: Array.from(info.linkTexts),
              }));

              cy.writeFile(jsonPath, allResults);

              const rows = [
                ['href', 'status', 'finalUrl', 'error', 'pages', 'linkTexts'],
                ...allResults.map((r) => [
                  r.href,
                  String(r.status ?? ''),
                  r.finalUrl,
                  r.error,
                  r.pages.join(' | '),
                  r.linkTexts.join(' | '),
                ]),
              ];
              cy.writeFile(csvPath, textToCsv(rows));

              cy.log(
                `DONE — checked ${allResults.length} external links collected from sitemap pages.`
              );
              cy.log(`JSON: ${jsonPath}`);
              cy.log(`CSV : ${csvPath}`);
            });
        });
    });
  });
});

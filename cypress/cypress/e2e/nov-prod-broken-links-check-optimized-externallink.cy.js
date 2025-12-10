// cypress/e2e/nov-prod-broken-links-check-optimized-externallink.cy.js
//
// Sitemap-driven external link extractor
// -------------------------------------
// 1. Fetch sitemap.xml
// 2. For each internal page listed in the sitemap:
//    - GET the HTML via cy.request()
//    - Parse all <a href="..."> tags
//    - Filter to external-domain links (not i5k.nal.usda.gov / i5k-dev.nal.usda.gov)
// 3. Collect all external links (with page and linkText), de-duplicated by href
// 4. Write JSON + CSV reports under cypress/reports/
//
// This spec does *not* check whether the external links are broken.
// It only collects them.

Cypress.on('uncaught:exception', () => false);

describe('External Links Extractor - All Sitemap Pages', () => {
  const SITEMAP_URL = 'https://i5k-dev.nal.usda.gov/sitemap.xml';

  // Internal domains — anything else is considered "external"
  const INTERNAL_DOMAINS = ['i5k.nal.usda.gov', 'i5k-dev.nal.usda.gov'];

  const allExternalLinks = [];      // { page, href, linkText }
  const seenExternalHrefs = new Set(); // global de-duplication by href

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

  beforeEach(() => {
    cy.viewport(1280, 1000);
  });

  it('visits all sitemap pages, grabs all external links, outputs CSV', () => {
    // 1) Fetch the sitemap
    cy.request({
      url: SITEMAP_URL,
      method: 'GET',
      failOnStatusCode: false,
      timeout: 30000,
      headers: { Accept: 'application/xml,text/xml,*/*' },
    }).then((resp) => {
      const xml = typeof resp.body === 'string' ? resp.body : String(resp.body || '');
      const allUrls = parseSitemapUrls(xml);

      // Keep only URLs from our internal domains
      const pageUrls = allUrls.filter((u) => {
        try {
          const host = new URL(u).hostname.toLowerCase();
          return INTERNAL_DOMAINS.includes(host);
        } catch {
          return false;
        }
      });

      cy.log(`Sitemap pages (internal): ${pageUrls.length}`);

      // 2) For each page: fetch HTML and extract external links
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
              const html = typeof pageRes.body === 'string'
                ? pageRes.body
                : String(pageRes.body || '');

              // If it doesn't look like HTML, skip
              if (!/[<]html|<!doctype html/i.test(html)) return;

              const parser = new DOMParser();
              const doc = parser.parseFromString(html, 'text/html');
              const anchors = Array.from(doc.querySelectorAll('a[href]'));

              // All of these operations are synchronous (no cy.* inside)
              anchors.forEach((node) => {
                const hrefRaw = node.getAttribute('href');
                if (isSkippableHref(hrefRaw)) return;

                let abs;
                try {
                  abs = new URL(hrefRaw, pageUrl).href;
                } catch {
                  return;
                }

                // Only external
                if (isInternal(abs)) return;

                // Global de-dupe by absolute href
                if (seenExternalHrefs.has(abs)) return;
                seenExternalHrefs.add(abs);

                const linkText = (node.textContent || '').trim().slice(0, 200);

                allExternalLinks.push({
                  page: pageUrl,
                  href: abs,
                  linkText,
                });
              });

              if ((idx + 1) % 50 === 0) {
                cy.log(
                  `Progress: ${idx + 1}/${pageUrls.length} pages, ` +
                    `${seenExternalHrefs.size} unique external links collected`
                );
              }
            });
        })
        .then(() => {
          // 3) Write outputs at the end
          const stamp = Date.now();
          const jsonPath = `cypress/reports/external-links-from-sitemap-${stamp}.json`;
          const csvPath = `cypress/reports/external-links-from-sitemap-${stamp}.csv`;

          cy.log(
            `Total unique external links collected: ${seenExternalHrefs.size}`
          );

          // JSON
          cy.writeFile(jsonPath, allExternalLinks);

          // CSV
          const rows = [
            ['page', 'href', 'linkText'],
            ...allExternalLinks.map((r) => [
              r.page,
              r.href,
              r.linkText || '',
            ]),
          ];
          cy.writeFile(csvPath, textToCsv(rows));

          cy.log(`External links JSON written to: ${jsonPath}`);
          cy.log(`External links CSV  written to: ${csvPath}`);
        });
    });
  });
});

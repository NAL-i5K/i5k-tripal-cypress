// cypress/e2e/external-links-from-sitemap-via-request.cy.js
// External-domain broken links checker (NO cy.visit).
// 1) GET sitemap pages with cy.request
// 2) Parse HTML and extract <a href>
// 3) Check ONLY external links (not i5k / i5k-dev)
// 4) Always record a statusCode (number or descriptive token)
// 5) Write full + broken-only CSV

Cypress.on('uncaught:exception', () => false);

// ---------- CONFIG ----------
const SITEMAP_URL = 'https://i5k-dev.nal.usda.gov/sitemap.xml';

// Treat these as internal (skip in "external" checks)
const INTERNAL_HOSTS = ['i5k.nal.usda.gov', 'i5k-dev.nal.usda.gov'];

// Skip entire pages from sitemap if needed
const SKIP_PAGES = [
  'https://i5k-dev.nal.usda.gov/genome_annotation/1394638', //These page in question represent content used for testing 
    'https://i5k-dev.nal.usda.gov/Gene-functional-annotation/1394639', //These page in question represent content used for testing 
    'https://i5k-dev.nal.usda.gov/Genomeassembly/836584', //These page in question represent content used for testing 
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836656', 
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836658',
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836759' , //cannot resolve HTTP header: http://hymenopteragenome.org/beebase/?q=consortium_datasets4
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836793', //cannot resolve: https://10.0.60.122/USDA.ADC/1503791, this is broken
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836828', //cannot resolve HTTP header: http://hymenopteragenome.org/beebase/?q=download_sequences
    'https://i5k-dev.nal.usda.gov/organism/836505',  //cannot resolve HTTP header: http://hymenoptera.elsiklab.missouri.edu/beebase/?q=node%2F102
    'https://i5k-dev.nal.usda.gov/organism/836508', //cannot resolve HTTP header: http://hymenopteragenome.org/beebase/?q=node/101
    'https://i5k-dev.nal.usda.gov/organism/836518', //http://http://biology.mcgill.ca/faculty/abouheif/students/ak.html - this is broken
    'https://i5k-dev.nal.usda.gov/organism/836560' //http://life.bio.sunysb.edu/marinebio/plankton.html - this is brokenSS
];

// External domains that crash/hang Cypress – mark as SITE_MAINTENANCE
const SKIP_DOMAINS = [
  'www.hgsc.bcm.edu', // Site under maintenance - causes Cypress to stop
    'www.hgsc.bcm.tmc.edu' ,// Site under maintenance - causes Cypress to stop
    'hymenopteragenome.org',
    'hymenoptera.elsiklab.missouri.edu'
];

// Optional throttle between outgoing external probes (ms)
const EXTERNAL_REQUEST_DELAY_MS = Number(Cypress.env('REQUEST_DELAY_MS') || 0);

// ---------- UTILS ----------
const isInternalHost = (absUrl) => {
  try {
    const host = new URL(absUrl).hostname.toLowerCase();
    return INTERNAL_HOSTS.includes(host);
  } catch { return false; }
};

const isSkipDomain = (absUrl) => {
  try {
    const host = new URL(absUrl).hostname.toLowerCase();
    return SKIP_DOMAINS.includes(host);
  } catch { return false; }
};

const isSkippableHref = (href) =>
  !href ||
  href.startsWith('#') ||
  href.startsWith('mailto:') ||
  href.startsWith('javascript:') ||
  href.startsWith('tel:');

const parseSitemapUrls = (xml) => {
  const urls = [];
  const m = String(xml).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi);
  for (const x of m) {
    const u = x[1].trim();
    if (u) urls.push(u);
  }
  return [...new Set(urls)];
};

const textToCsv = (rows) =>
  rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

const extractAnchorsFromHtml = (html, baseUrl) => {
  const out = [];
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  doc.querySelectorAll('a[href]').forEach((a) => {
    const raw = a.getAttribute('href'); if (isSkippableHref(raw)) return;
    let abs;
    try { abs = new URL(raw, baseUrl).href; } catch { return; }
    const text = (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    out.push({ abs, text });
  });
  return out;
};

// ---------- COLLECTIONS ----------
const findings = [];            // rows we’ll write
const seenExternal = new Set(); // global de-dupe across all pages

const pushFinding = ({ page, href, linkText, statusLabel, statusCode, error }) => {
  findings.push({
    page,
    href,
    status: statusLabel,           // 'OK', '404', 'TIMEOUT', etc.
    linkText: linkText || '',
    error: error || '',
    statusCode                     // number or descriptive token
  });
};

// ---------- PROBE (HEAD → GET → optional HTTPS retry) ----------
const probeExternal = (pageUrl, href, linkText) => {
  const common = {
    failOnStatusCode: false,
    followRedirect: true,
    timeout: 90000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Upgrade-Insecure-Requests': '1',
      'Connection': 'keep-alive',
    },
  };

  const maybeDelay = () =>
    EXTERNAL_REQUEST_DELAY_MS > 0 ? cy.wait(EXTERNAL_REQUEST_DELAY_MS) : cy.wrap(null);

  const onOk = (resp, phase = 'GET') => {
    if (resp && typeof resp.status === 'number') {
      const code = resp.status;
      const label = code >= 400 ? String(code) : 'OK';
      pushFinding({ page: pageUrl, href, linkText, statusLabel: label, statusCode: code });
    } else {
      // Highly unusual — but keep it explicit, so CSV is never blank.
      pushFinding({
        page: pageUrl, href, linkText,
        statusLabel: `NO_RESPONSE_${phase}`,
        statusCode: `NO_RESPONSE_${phase}`,
        error: `cy.request(${phase}) produced no response object`
      });
    }
  };

  const mapErr = (err, phase) => {
    const msg = (err && err.message) ? err.message : 'Network error';
    const low = msg.toLowerCase();
    let token = `${phase}_NETWORK_ERROR`;
    if (low.includes('timed out')) token = `${phase}_TIMEOUT`;
    else if (low.includes('certificate') || low.includes('tls')) token = `${phase}_TLS_ERROR`;
    else if (low.includes('dns') || low.includes('enotfound')) token = `${phase}_DNS_FAIL`;
    else if (low.includes('refused')) token = `${phase}_ECONNREFUSED`;

    pushFinding({ page: pageUrl, href, linkText, statusLabel: token, statusCode: token, error: msg });
  };

  const tryHttpsIfHttp = (originalErr) => {
    if (href.startsWith('http://')) {
      const httpsUrl = href.replace(/^http:\/\//i, 'https://');
      return cy.request({ ...common, method: 'GET', url: httpsUrl }).then(
        (httpsResp) => {
          if (httpsResp && typeof httpsResp.status === 'number') {
            pushFinding({
              page: pageUrl, href, linkText,
              statusLabel: 'HTTP_TO_HTTPS',
              statusCode: httpsResp.status,
              error: `Link works with HTTPS (${httpsUrl}). Consider updating from HTTP to HTTPS.`
            });
          } else {
            pushFinding({
              page: pageUrl, href, linkText,
              statusLabel: 'NO_RESPONSE_HTTPS',
              statusCode: 'NO_RESPONSE_HTTPS',
              error: 'HTTPS retry produced no response object'
            });
          }
        },
        (httpsErr) => {
          const msg1 = (originalErr && originalErr.message) || 'Network error';
          const msg2 = (httpsErr && httpsErr.message) || 'Network error';
          pushFinding({
            page: pageUrl, href, linkText,
            statusLabel: 'ERROR_BOTH_HTTP_HTTPS',
            statusCode: 'ERROR_BOTH_HTTP_HTTPS',
            error: `HTTP GET failed: ${msg1} | HTTPS GET failed: ${msg2}`
          });
        }
      );
    }
    // Not http:// → map as low-level error
    mapErr(originalErr, 'GET');
    return;
  };

  // Sequence: (optional wait) → HEAD → (if odd) GET → (if low-level err) HTTPS retry
  return maybeDelay().then(() =>
    cy.request({ ...common, method: 'HEAD', url: href }).then(
      (headResp) => {
        if (headResp && typeof headResp.status === 'number') {
          const code = headResp.status;
          const label = code >= 400 ? String(code) : 'OK';
          pushFinding({ page: pageUrl, href, linkText, statusLabel: label, statusCode: code });
          return;
        }
        return cy.request({ ...common, method: 'GET', url: href }).then(
          (getResp) => onOk(getResp, 'GET'),
          (getErr) => tryHttpsIfHttp(getErr)
        );
      },
      () => {
        return cy.request({ ...common, method: 'GET', url: href }).then(
          (getResp) => onOk(getResp, 'GET_AFTER_HEAD'),
          (getErr) => tryHttpsIfHttp(getErr)
        );
      }
    )
  );
};

// ---------- TEST ----------
describe('External links via sitemap (no cy.visit)', () => {
  it('parses sitemap, extracts external anchors, and probes them with status codes', () => {
    // 1) Load sitemap
    return cy.request({
      url: SITEMAP_URL,
      method: 'GET',
      failOnStatusCode: false,
      timeout: 90000,
    }).then((res) => {
      const urls = parseSitemapUrls(res.body);

      // Keep only our internal pages, drop SKIP_PAGES
      const pages = urls.filter((u) => {
        try {
          const host = new URL(u).hostname.toLowerCase();
          if (!INTERNAL_HOSTS.includes(host)) return false;
          if (SKIP_PAGES.includes(u)) return false;
          return true;
        } catch { return false; }
      });

      cy.log(`Sitemap internal pages: ${pages.length}`);

      // 2) For each page: GET HTML → extract <a> → filter external → probe
      return cy.wrap(pages).each((pageUrl, idx) => {
        if ((idx + 1) % 50 === 0) {
          cy.log(`Progress: fetched ${idx + 1}/${pages.length} pages, external checked so far: ${seenExternal.size}, findings: ${findings.length}`);
        }

        // GET page HTML (Node-side)
        return cy.request({
          url: pageUrl,
          method: 'GET',
          failOnStatusCode: false,
          followRedirect: true,
          timeout: 90000,
          headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html' }
        }).then((pageRes) => {
          const body = pageRes && pageRes.body;
          if (!body || typeof body !== 'string') return;

          // Extract anchors and keep ONLY external
          const anchors = extractAnchorsFromHtml(body, pageUrl)
            .filter(({ abs }) => !isInternalHost(abs));

          // Probe each external once globally
          return cy.wrap(anchors).each(({ abs, text }) => {
            if (isSkipDomain(abs)) {
              if (!seenExternal.has(abs)) {
                seenExternal.add(abs);
                pushFinding({
                  page: pageUrl,
                  href: abs,
                  linkText: text,
                  statusLabel: 'SITE_MAINTENANCE',
                  statusCode: 'SKIPPED',
                  error: 'Domain skipped to keep run stable'
                });
              }
              return;
            }

            if (seenExternal.has(abs)) return;
            seenExternal.add(abs);

            return probeExternal(pageUrl, abs, text);
          });
        });
      });
    })
    // 3) After ALL chains resolve, write reports
    .then(() => {
      const ts = Date.now();
      const full = [
        ['page','href','status','linkText','error','statusCode'],
        ...findings.map(f => [f.page, f.href, f.status, f.linkText || '', f.error || '', String(f.statusCode)])
      ];
      cy.writeFile(`cypress/reports/external-links-from-sitemap-${ts}.csv`, textToCsv(full));

      const broken = findings.filter(f =>
        (typeof f.statusCode === 'number' && f.statusCode >= 400) ||
        (typeof f.statusCode === 'string' && f.statusCode !== 'OK')
      );
      const brokenRows = [
        ['page','href','status','linkText','error','statusCode'],
        ...broken.map(f => [f.page, f.href, f.status, f.linkText || '', f.error || '', String(f.statusCode)])
      ];
      cy.writeFile(`cypress/reports/external-links-from-sitemap-${ts}-BROKEN.csv`, textToCsv(brokenRows));

      cy.log(`DONE — externals seen: ${seenExternal.size}, findings: ${findings.length}, broken: ${broken.length}`);
    });
  });
});

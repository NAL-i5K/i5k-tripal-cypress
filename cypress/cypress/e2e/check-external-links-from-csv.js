#!/usr/bin/env node
/**
 * Check external URLs from a CSV file and report HTTP status.
 *
 * - Reads a CSV with a column named "href" (or first column if no header).
 * - Skips internal domains if you want (you can tweak INTERNAL_DOMAINS).
 * - Handles ONLY http/https; ftp/mailto/etc. are marked as unsupported_protocol,
 *   NOT fatal.
 * - Uses Node http/https with a hard timeout (default 120s).
 * - Runs with concurrency (default 8 workers).
 *
 * Usage:
 *   node check-external-links-from-csv.js path/to/external-links-from-sitemap.csv
 *
 * Optional env:
 *   EXTERNAL_TIMEOUT_MS=120000   // per-request timeout (ms)
 *   WORKERS=8                    // concurrency
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const http = require('http');
const https = require('https');
const { URL } = require('url');

// ---------- CONFIG ----------
const CSV_PATH = process.argv[2];
if (!CSV_PATH) {
  console.error('Usage: node check-external-links-from-csv.js <csv-path>');
  process.exit(1);
}

// You can treat these as "internal" and skip them if desired.
// For pure external checks you probably already filtered them out in CSV.
const INTERNAL_DOMAINS = new Set([
  'i5k.nal.usda.gov',
  'i5k-dev.nal.usda.gov',
]);

// Default: 120 seconds per request (can override with env)
const DEFAULT_TIMEOUT_MS = Number(process.env.EXTERNAL_TIMEOUT_MS || '120000');

// Number of concurrent workers
const WORKERS = Number(process.env.WORKERS || '8');

// ---------- FETCH WITH NODE (http/https only) ----------
function fetchWithNode(urlString, { timeoutMs = DEFAULT_TIMEOUT_MS, maxRedirects = 10, insecure = false } = {}) {
  return new Promise((resolve) => {
    let currentUrl = urlString;
    let redirects = 0;

    const ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/120 Safari/537.36';

    const doRequest = () => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch (e) {
        return resolve({
          url: urlString,
          status: null,
          finalUrl: currentUrl,
          redirectedTo: null,
          error: 'invalid_url',
        });
      }

      // 🚫 NEW: guard against unsupported protocols like ftp:, mailto:, etc.
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return resolve({
          url: urlString,
          status: null,
          finalUrl: currentUrl,
          redirectedTo: null,
          error: `unsupported_protocol:${parsed.protocol}`,
        });
      }

      const isHttps = parsed.protocol === 'https:';
      const lib = isHttps ? https : http;

      const agent = isHttps
        ? new https.Agent({ keepAlive: false, rejectUnauthorized: !insecure })
        : new http.Agent({ keepAlive: false });

      let req;
      try {
        req = lib.request(
          {
            method: 'GET', // use GET (HEAD is often blocked)
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port || (isHttps ? 443 : 80),
            path: parsed.pathname + (parsed.search || ''),
            headers: {
              'User-Agent': ua,
              'Accept':
                'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
              Connection: 'close',
            },
            agent,
            timeout: Math.max(1, timeoutMs),
          },
          (res) => {
            const statusCode = res.statusCode || 0;
            const headers = res.headers || {};

            // Redirects (3xx + Location)
            if (
              statusCode >= 300 &&
              statusCode < 400 &&
              headers.location &&
              redirects < maxRedirects
            ) {
              redirects += 1;
              try {
                currentUrl = new URL(headers.location, currentUrl).href;
              } catch {
                res.resume();
                return resolve({
                  url: urlString,
                  status: statusCode,
                  finalUrl: currentUrl,
                  redirectedTo: headers.location,
                  error: 'bad_location_header',
                });
              }
              res.resume();
              return doRequest();
            }

            res.resume(); // we only care about status
            resolve({
              url: urlString,
              status: statusCode,
              finalUrl: currentUrl,
              redirectedTo: null,
              error: null,
            });
          }
        );
      } catch (err) {
        // This also catches protocol-level issues just in case
        return resolve({
          url: urlString,
          status: null,
          finalUrl: currentUrl,
          redirectedTo: null,
          error: err.message || 'request_create_failed',
        });
      }

      req.on('timeout', () => {
        req.destroy(new Error('timeout'));
      });

      req.on('error', (err) => {
        resolve({
          url: urlString,
          status: null,
          finalUrl: currentUrl,
          redirectedTo: null,
          error: err.message || 'error',
        });
      });

      req.end();
    };

    doRequest();
  });
}

// ---------- CSV READER ----------
async function readUrlsFromCsv(csvPath) {
  const urls = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(csvPath),
    crlfDelay: Infinity,
  });

  let headerParsed = false;
  let hrefIndex = -1;

  for await (const line of rl) {
    if (!headerParsed) {
      const cols = line.split(',');
      const cleaned = cols.map((c) => c.replace(/^"|"$/g, '').trim());

      // look for "href" header
      hrefIndex = cleaned.findIndex((h) => h.toLowerCase() === 'href');

      if (hrefIndex === -1) {
        // No header row → assume first column is href
        hrefIndex = 0;
        console.log(
          'No explicit "href" header found. Assuming column 1 contains URLs.'
        );
        headerParsed = true;
      } else {
        console.log('Detected "href" column at index:', hrefIndex);
        headerParsed = true;
        // Skip the header row
        continue;
      }
    } else {
      if (!line.trim()) continue;
      const cols = line.split(',');
      const href = (cols[hrefIndex] || '').replace(/^"|"$/g, '').trim();
      if (!href) continue;
      urls.push(href);
    }
  }

  return Array.from(new Set(urls));
}

// ---------- MAIN WORKER LOGIC ----------
async function main() {
  const absPath = path.resolve(CSV_PATH);
  console.log('Reading:', absPath);

  if (!fs.existsSync(absPath)) {
    console.error('File does not exist:', absPath);
    process.exit(1);
  }

  const urls = await readUrlsFromCsv(absPath);

  console.log('Total external URLs to check:', urls.length);
  console.log('Timeout per URL (ms):', DEFAULT_TIMEOUT_MS);
  console.log('Workers:', WORKERS);

  let index = 0;
  const results = [];
  const startTime = Date.now();

  async function worker(workerId) {
    let count = 0;
    while (true) {
      let i;
      if (index >= urls.length) break;
      i = index++;
      const url = urls[i];

      // Skip clearly internal domains if they slipped in
      try {
        const host = new URL(url).hostname.toLowerCase();
        if (INTERNAL_DOMAINS.has(host)) {
          results.push({
            url,
            status: null,
            finalUrl: url,
            error: 'internal_domain_skipped',
          });
          continue;
        }
      } catch {
        // invalid URL; still try to fetch, fetchWithNode will mark invalid_url
      }

      const out = await fetchWithNode(url, {
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxRedirects: 10,
        insecure: false,
      });

      results.push(out);
      count++;
      if (count % 1 === 0) {
        console.log(
          `Worker ${workerId}: ${count} done, last: ${url} -> status=${out.status}, error=${out.error || ''}`
        );
      }
    }
  }

  const workerPromises = [];
  for (let w = 0; w < WORKERS; w++) {
    workerPromises.push(worker(w + 1));
  }

  try {
    await Promise.all(workerPromises);
  } catch (e) {
    console.error('Fatal error in workers:', e);
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`All done in ${elapsed}s. Total results: ${results.length}`);

  // Write outputs next to CSV
  const base = absPath.replace(/\.csv$/i, '');
  const jsonPath = `${base}-checked.json`;
  const csvPath = `${base}-checked.csv`;

  fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf8');

  const header = ['url', 'status', 'finalUrl', 'error'];
  const rows = [header, ...results.map((r) => [
    r.url,
    r.status !== null ? String(r.status) : '',
    r.finalUrl || '',
    r.error || '',
  ])];

  const csvOut = rows
    .map((row) =>
      row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')
    )
    .join('\n');

  fs.writeFileSync(csvPath, csvOut, 'utf8');

  console.log('Wrote:', jsonPath);
  console.log('Wrote:', csvPath);

  // quick summary
  const broken = results.filter((r) => typeof r.status === 'number' && r.status >= 400);
  const timeouts = results.filter(
    (r) =>
      r.status === null &&
      (r.error || '').toLowerCase().includes('timeout')
  );
  const unsupported = results.filter(
    (r) => (r.error || '').startsWith('unsupported_protocol')
  );

  console.log(`Broken (HTTP >=400): ${broken.length}`);
  console.log(`Timeout / network errors: ${timeouts.length}`);
  console.log(`Unsupported protocol (ftp/etc): ${unsupported.length}`);
}

main().catch((e) => {
  console.error('Fatal error:', e);
  process.exit(1);
});

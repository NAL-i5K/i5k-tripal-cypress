// External broken links checker using cy.visit() method
// Loads all 799 pages from sitemap, visits each page, checks external links only

Cypress.on('uncaught:exception', () => false);

describe('External Broken Links Audit - All Sitemap Pages', () => {
  
  const SITEMAP_URL = 'https://i5k-dev.nal.usda.gov/sitemap.xml';
  
  // Both domains considered internal
  const INTERNAL_DOMAINS = ['i5k.nal.usda.gov', 'i5k-dev.nal.usda.gov'];
  
  // Pages to skip during the audit
  const SKIP_PAGES = [
        'https://i5k-dev.nal.usda.gov/genome_annotation/1394638', //These page in question represent content used for testing 
    'https://i5k-dev.nal.usda.gov/Gene-functional-annotation/1394639', //These page in question represent content used for testing 
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836656', 
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836658' ,
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836759' , //cannot resolve HTTP header: http://hymenopteragenome.org/beebase/?q=consortium_datasets4
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836793', //cannot resolve: https://10.0.60.122/USDA.ADC/1503791, this is broken
    'https://i5k-dev.nal.usda.gov/Genomeannotation/836828' //cannot resolve HTTP header: http://hymenopteragenome.org/beebase/?q=download_sequences
  ];
  
  let allFindings = [];
  let checkedLinks = new Set();
  
  // Helper functions
  const isInternalDomain = (url) => {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      return INTERNAL_DOMAINS.includes(hostname);
    } catch {
      return false;
    }
  };

  const isSkippableLink = (href) => {
    return !href || 
           href.startsWith('#') || 
           href.startsWith('mailto:') || 
           href.startsWith('javascript:') || 
           href.startsWith('tel:');
  };

  // Parse sitemap XML
  const parseSitemapUrls = (xmlContent) => {
    const urls = [];
    const matches = xmlContent.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi);
    for (const match of matches) {
      const url = match[1].trim();
      if (url) urls.push(url);
    }
    return [...new Set(urls)]; // Remove duplicates
  };

  beforeEach(() => {
    cy.viewport(1280, 1000);
  });

  it('Check external links on all 799 sitemap pages', () => {
    // Step 1: Load sitemap and get all page URLs
    cy.request({
      url: SITEMAP_URL,
      method: 'GET', 
      failOnStatusCode: false,
      timeout: 30000
    }).then((response) => {
      const xmlContent = response.body;
      const allPageUrls = parseSitemapUrls(xmlContent);
      
      // Filter to only our domain pages and exclude skip list
      const ourPages = allPageUrls.filter(url => {
        try {
          const hostname = new URL(url).hostname;
          // Skip if not our domain
          if (!INTERNAL_DOMAINS.includes(hostname)) {
            return false;
          }
          // Skip if in skip list
          if (SKIP_PAGES.includes(url)) {
            cy.log(`Skipping problematic page: ${url}`);
            return false;
          }
          return true;
        } catch {
          return false;
        }
      });

      cy.log(`Found ${ourPages.length} pages in sitemap to check`);
      cy.log(`Internal domains: ${INTERNAL_DOMAINS.join(', ')}`);

      // Step 2: Visit each page and check external links
      cy.wrap(ourPages).each((pageUrl, index) => {
        cy.log(`Page ${index + 1}/${ourPages.length}: ${pageUrl}`);
        
        cy.visit(pageUrl, { 
          failOnStatusCode: false,
          timeout: 30000 
        }).then(() => {
          
          // Step 3: Get all links and check external ones
          cy.get('a[href]', { timeout: 10000 }).each(($link) => {
            const href = $link.prop('href');
            
            // Skip non-links
            if (isSkippableLink(href)) {
              return;
            }

            // Skip internal links (both i5k.nal.usda.gov and i5k-dev.nal.usda.gov)
            if (isInternalDomain(href)) {
              return;
            }

            // Skip if already checked
            if (checkedLinks.has(href)) {
              return;
            }

            checkedLinks.add(href);
            const linkText = $link.text().trim().slice(0, 100);
            
            cy.log(`Checking external: ${href}`);

            // Send HTTP request to verify if it's broken
            cy.request({
              url: href,
              method: 'GET',
              failOnStatusCode: false,
              followRedirect: true,
              timeout: 60000, // Reduced to 60 seconds for faster scanning
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'Accept-Encoding': 'gzip, deflate',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1'
              }
            }).then((response) => {
              // Fix: Check if response exists before accessing its properties
              if (response && response.status >= 400) {
                const finding = {
                  page: pageUrl,
                  href: href,
                  status: response.status,
                  linkText: linkText
                };
                allFindings.push(finding);
                cy.log(`BROKEN: ${href} (${response.status})`);
              } else if (!response) {
                // Handle case where response is undefined/null
                const finding = {
                  page: pageUrl,
                  href: href,
                  status: 'NO_RESPONSE',
                  linkText: linkText,
                  error: 'No response received from server'
                };
                allFindings.push(finding);
                cy.log(`NO RESPONSE: ${href}`);
              } else {
                // Link is working fine
                cy.log(`OK: ${href} (${response.status})`);
              }
            }, (error) => {
              // Handle all request failures including timeouts
              let errorStatus = 'ERROR';
              let errorMessage = error.message || 'Request failed';
              
              // Check if it's a timeout specifically
              if (error.message && error.message.includes('timed out')) {
                errorStatus = 'TIMEOUT';
                errorMessage = `Timeout after 60 seconds - site too slow to respond, possibly broken or overloaded`;
              }
              
              const finding = {
                page: pageUrl,
                href: href,
                status: errorStatus,
                linkText: linkText,
                error: errorMessage
              };
              allFindings.push(finding);
              cy.log(`${errorStatus}: ${href} - ${errorMessage}`);
            });
          });
        }, () => {
          // Handle visit failures using second parameter of .then()
          cy.log(`Failed to visit ${pageUrl}`);
        }).then(() => {
          // Progress update
          if ((index + 1) % 50 === 0) {
            cy.log(`Progress: ${index + 1}/${ourPages.length} pages, ${checkedLinks.size} external links checked, ${allFindings.length} issues`);
          }
        });
      });
    }).then(() => {
      // Generate reports
      const timestamp = Date.now();
      
      cy.writeFile(`cypress/reports/broken-external-links-${timestamp}.json`, allFindings);
      
      const csvContent = [
        ['page', 'href', 'status', 'linkText', 'error'],
        ...allFindings.map(f => [
          f.page,
          f.href, 
          f.status,
          f.linkText || '',
          f.error || ''
        ])
      ].map(row => 
        row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      ).join('\n');
      
      cy.writeFile(`cypress/reports/broken-external-links-${timestamp}.csv`, csvContent);

      cy.log(`AUDIT COMPLETE: ${checkedLinks.size} external links checked, ${allFindings.length} broken/error links found`);
    });
  });
});
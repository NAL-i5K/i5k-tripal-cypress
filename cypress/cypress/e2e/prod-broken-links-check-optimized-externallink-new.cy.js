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

  // Domains to skip checking (mark as broken without testing)
  const SKIP_DOMAINS = [
    'www.hgsc.bcm.edu', // Site under maintenance - causes Cypress to stop
    'www.hgsc.bcm.tmc.edu' ,// Site under maintenance - causes Cypress to stop
    'hymenopteragenome.org',
    'hymenoptera.elsiklab.missouri.edu'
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

  // Check if URL belongs to a domain we should skip checking
  const isSkipDomain = (url) => {
    try {
      const hostname = new URL(url).hostname.toLowerCase();
      return SKIP_DOMAINS.includes(hostname);
    } catch {
      return false;
    }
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

            // Check if this is a domain we should skip and mark as broken
            if (isSkipDomain(href)) {
              // Skip if already checked
              if (checkedLinks.has(href)) {
                return;
              }
              
              checkedLinks.add(href);
              const linkText = $link.text().trim().slice(0, 100);
              
              const finding = {
                page: pageUrl,
                href: href,
                status: 'SITE_MAINTENANCE',
                linkText: linkText,
                error: 'Site under maintenance - skipped to prevent Cypress from stopping'
              };
              allFindings.push(finding);
              cy.log(`SKIPPED (maintenance): ${href} - Site under maintenance`);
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
              timeout: 90000, // Reduced to 90 seconds for faster scanning 
              headers: { 
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36', 
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8', 
                'Accept-Language': 'en-US,en;q=0.5', 
                'Accept-Encoding': 'gzip, deflate', 
                'Connection': 'keep-alive', 
                'Upgrade-Insecure-Requests': '1' 
              } 
            }).then((response) => { 
              // Success callback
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
                cy.log(`OK: ${href} (${response.status})`); 
              } 
            }, (error) => {
              // Error callback - handles all failures including network errors
              cy.log(`Request failed for ${href}: ${error.message}`);
              
              // Check if it's a timeout specifically 
              if (error.message && error.message.includes('timed out')) { 
                const finding = { 
                  page: pageUrl, 
                  href: href, 
                  status: 'TIMEOUT', 
                  linkText: linkText, 
                  error: `Timeout after 90 seconds - site too slow to respond, possibly broken or overloaded` 
                }; 
                allFindings.push(finding); 
                cy.log(`TIMEOUT: ${href} - ${finding.error}`); 
              } else if (href.startsWith('http://')) {
                // Try HTTPS version if HTTP failed
                const httpsUrl = href.replace('http://', 'https://');
                cy.log(`HTTP failed, trying HTTPS: ${httpsUrl}`);
                
                cy.request({
                  url: httpsUrl,
                  method: 'GET',
                  failOnStatusCode: false,
                  followRedirect: true,
                  timeout: 90000,
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.5',
                    'Accept-Encoding': 'gzip, deflate',
                    'Connection': 'keep-alive',
                    'Upgrade-Insecure-Requests': '1'
                  }
                }).then((response) => {
                  if (response && response.status >= 400) {
                    const finding = {
                      page: pageUrl,
                      href: href,
                      status: response.status,
                      linkText: linkText,
                      error: `HTTPS version also failed with status ${response.status}`
                    };
                    allFindings.push(finding);
                    cy.log(`BROKEN (HTTPS also failed): ${httpsUrl} (${response.status})`);
                  } else if (!response) {
                    const finding = {
                      page: pageUrl,
                      href: href,
                      status: 'NO_RESPONSE',
                      linkText: linkText,
                      error: 'HTTPS version also gave no response'
                    };
                    allFindings.push(finding);
                    cy.log(`NO RESPONSE (HTTPS also failed): ${httpsUrl}`);
                  } else {
                    // HTTPS version works!
                    cy.log(`FIXED with HTTPS: ${httpsUrl} (${response.status}) - Original HTTP link should be updated`);
                    const finding = {
                      page: pageUrl,
                      href: href,
                      status: 'HTTP_TO_HTTPS',
                      linkText: linkText,
                      error: `Link works with HTTPS (${httpsUrl}) - consider updating from HTTP to HTTPS`
                    };
                    allFindings.push(finding);
                  }
                }, (httpsError) => {
                  // Both HTTP and HTTPS failed
                  const finding = {
                    page: pageUrl,
                    href: href,
                    status: 'ERROR',
                    linkText: linkText,
                    error: `Both HTTP and HTTPS failed. HTTP: ${error.message}, HTTPS: ${httpsError.message || 'Network error'}`
                  };
                  allFindings.push(finding);
                  cy.log(`ERROR (both HTTP & HTTPS failed): ${href}`);
                });
              } else {
                // Regular error handling for non-HTTP links or other network errors
                const finding = { 
                  page: pageUrl, 
                  href: href, 
                  status: 'ERROR', 
                  linkText: linkText, 
                  error: error.message || 'Network error'
                }; 
                allFindings.push(finding); 
                cy.log(`ERROR: ${href} - ${finding.error}`); 
              }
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
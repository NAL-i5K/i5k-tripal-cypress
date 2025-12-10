describe("Verifing landing page", () => {
  it('Visit the base url', () => {
    // Visit GeoData base URL
    cy.visit(Cypress.env('homeUrl')), {
      timeout: 50000, // increase total time for the visit to resolve
      onBeforeLoad (contentWindow) {
        // contentWindow is the remote page's window object
        expect(typeof contentWindow === 'object').to.be.true
      },
      onLoad (contentWindow) {
        // contentWindow is the remote page's window object
        expect(typeof contentWindow === 'object').to.be.true
      },
    }

  })
});


describe("Inspect skip link, offical banner, site branding, nav, google translate tool and search", () => {
  it("Verify skip link", () => {
    cy.visit(Cypress.env('homeUrl'));
 
    // Header section  
    //cy.get("#skip-link").should("not.be.visible")
  });
});
  
describe("Verify official banner", () => {
  it("Have official banner", () => {  
    cy.visit(Cypress.env('homeUrl'));
    cy.get(".official-website-banner").should("be.visible")
  });
});
  
describe("Verify header elements", () => {
  it("Have latest news", () => {  
    cy.visit(Cypress.env('homeUrl'));
    cy.get(".site-branding").should("be.visible").contains(Cypress.env('siteBranding'))
    cy.get("#navbar").should("be.visible")
   // cy.get(".block-tripal-elasticsearch").should("be.visible")
  });
});
  
describe("Verify Jumbotron Search", () => {
  it("Have search", () => {  
  // Jumbotron - search
  cy.visit(Cypress.env('homeUrl'));
  cy.get("body > div.dialog-off-canvas-main-canvas > div.main-container.container.js-quickedit-main-content > div > section > div.block.block-layout-builder.block-inline-blockhero.hero.clearfix > div.hero__callout__homepage.hero__callout--bg-dark.hero__callout--center").should("be.visible")
  cy.get("body > div.dialog-off-canvas-main-canvas > div.main-container.container.js-quickedit-main-content > div > section > div.block.block-layout-builder.block-inline-blockhero.hero.clearfix > div.hero__callout__homepage.hero__callout--bg-dark.hero__callout--center > div.field.field--name-hero-link.field--type-link.field--label-hidden.field--item").should("be.visible")
  cy.get("#search_box_input").should("be.visible")
  });
});
  
describe("Verify Quick links", () => {
  it("Have latest news", () => {      
  // Quick Links section
  cy.visit(Cypress.env('homeUrl'));
  cy.get(".js-quickedit-main-content").should("be.visible")
  //cy.get("#block-i5k-block-9 > div > div > h2").contains("Quick Links") 
  //cy.get("#block-i5k-block-9 > div > div > div > div > div > div:nth-child(1)").should("be.visible")
  //cy.get('#block-i5k-block-9 > div > div > div > div > div > div:nth-child(1) > header').should("be.visible")
  });
});

describe("Verify Footer", () => {
  it("Have USDA Link", () => {
    cy.visit(Cypress.env('homeUrl'));
    cy.get(".footer__secondary-section").should("be.visible")
    cy.get(".footer__secondary-section li a").contains(Cypress.env('nalHomeTitle'))
  });
});

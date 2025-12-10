describe("Checked homepage jumbo search, all components should present in the search result page", () => {  
    it("look for serach box from landing page  keyword", () => {
      cy.visit(Cypress.env('homeUrl'));
      //Searching keywork - cimex
      /*
      cy.get('body .jumbotron').then((jumbosearch) => {         
        if (jumbosearch.find('form').length > 0) {             
          cy.get('.jumbo-search input[name="search_box"]').type(Cypress.env("searchkeyword"));  
          cy.get('.jumbo-search button[type="submit"]').click()       
        }
          */
        cy.get('#search_box_input').should("be.visible");
        cy.get('#search_box_input').type('bee');  
        cy.get("body > div.dialog-off-canvas-main-canvas > div.main-container.container.js-quickedit-main-content > div > section > div.block.block-layout-builder.block-inline-blockhero.hero.clearfix > div.hero__callout__homepage.hero__callout--bg-dark.hero__callout--center > div.field.field--name-hero-link.field--type-link.field--label-hidden.field--item > form > button").click(); 
        cy.url().should("include", "bee");
      
      // Inspect search result page components
      cy.url().should("include", "bee");
      cy.get("#block-i5k-tripalcontenttype > h2").then((result) => {
        if (result.find('p').length > 0) {    
            cy.get('h1').should("be.visible");
            cy.findByText('Filter by Category').should("be.visible");
            cy.get(".pagination").should("be.visible");       
        }
    })    
  });
});
describe("Inspect search page functions, ", () => {
  it("Go find the search input", () => {
    cy.visit(Cypress.env('homeUrl'));
    cy.get("#navbar-collapse .menu li a").contains(Cypress.env('organismsMenuTitle')).click();
    cy.get('#edit-site-search').should("be.visible");
    cy.get('#edit-site-search').type('bee');  
    cy.get("#edit-actions-submit > span.icon.glyphicon.glyphicon-search").click(); 
    cy.wait(120000);
    cy.url().should("include", "bee");

    // Inspect search result page components
    cy.get("#block-i5k-tripalcontenttype > h2").then((result) => {
      if (result.find('p').length > 0) {    
        cy.get('h1').should("be.visible");
          cy.findByText('Filter by Category').should("be.visible");
          cy.get(".pagination").should("be.visible");     
      }
  })    
  });

});
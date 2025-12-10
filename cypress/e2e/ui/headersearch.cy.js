describe("Check header search block, and components in the search result page", () => {
  it("Inspect search block is present", () => {
    cy.visit(Cypress.env('homeUrl'));
    cy.get('header section').then((headerserach) => {
      if (headerserach.find('form').length > 0) {  
        cy.get("label").should("exist")  
        //Searching keywork - protein
        cy.get('#edit-site-search').should("be.visible");
    cy.get('#edit-site-search').type('bee');  
    cy.get("#edit-actions-submit > span.icon.glyphicon.glyphicon-search").click(); 
    cy.url().should("include", "bee");
        }
      }) 
      cy.get("#block-i5k-tripalcontenttype > h2").then((result) => {
        if (result.find('p').length > 0) {    
          cy.get('h1').should("be.visible");           
          cy.findByText('Filter by Category').should("be.visible");
          cy.get(".pagination").should("be.visible");
        } 
      })  
  });
});
describe("Inspect Data", () => {
  it("Should click the Data link", function()  {
     cy.visit(Cypress.env('homeUrl'));
     cy.get("#navbar-collapse .menu li > button.dropdown-toggle").contains(Cypress.env('dataMenuTitle')).click()
     cy.get("#navbar-collapse .menu li .dropdown-menu > li > a").contains(Cypress.env('downloadDataMenuTitle')).click()

    // Inspect search result page components
    cy.get(".breadcrumb").should("be.visible")
    cy.get("h1").should("be.visible")

/*  cy.get(".filetree").should("be.visible")
    cy.get(".files .folder .item-list .folder > .folder").should("not.be.visible")    
    cy.get(".expand").should("be.visible").click()
    cy.get(".files .folder .item-list .folder > .folder").should("be.visible")  */   
  });    
});
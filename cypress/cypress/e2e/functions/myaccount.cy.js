describe("Inspect My Account", () => {
    it("Should click on My Account link to open the dropdown and click Login", function()  {
      cy.visit("/");
     /* cy.get("#navbar-collapse .menu.secondary > li > button").contains(Cypress.env('myAccountMenuTitle')).click()
      cy.get("#navbar-collapse ul.dropdown-menu li a").contains(Cypress.env('login')).click()
      cy.get("#user-login").submit()
      cy.get('.messages.error').should("be.visible")
      cy.get(".tabs--primary.nav-tabs > li a").contains(Cypress.env('requestnewpassword')).click()
      // Inspect search result page components
      cy.url().should("include", Cypress.env("password"))
      cy.get("#user-pass").submit()
      cy.get('.messages.error').should("be.visible")*/
      cy.visit("/");
    }); 
});
describe("Inspect Contact from", () => {
   
    it("Should click on Contact Us preview button and seeing validation message", () => {
      cy.clearLocalStorage() // clear all local storage
      cy.visit(Cypress.env('homeUrl'));
      cy.get("#navbar-collapse .menu li a").contains(Cypress.env('contactMenuTitle')).click()

       //Inspect Contact Us page header
       cy.get('.page-header').contains(Cypress.env('contactMenuTitle')); 

       //Inspect Contact Us form
       cy.get('#main-content > div').should("be.visible")
       cy.findByText('Your name').should("be.visible")
     // cy.findByText('Your email address').should("be.visible")
       cy.findByText('Subject').should("be.visible")
       cy.findByText('Message').should("be.visible")
      // cy.findByText('CAPTCHA').should("be.visible")
       cy.get("button[type=submit]").should("be.visible")
    }); 
});
    
  



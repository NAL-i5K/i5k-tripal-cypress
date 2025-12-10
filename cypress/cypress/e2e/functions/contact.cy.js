describe("Inspect Contact page and from validation", () => {
   
    it("Should click on Contact Us preview button and seeing validation message", () => {

      cy.visit('/');
      cy.get("#navbar-collapse .menu li a").contains(Cypress.env('contactMenuTitle')).click()  

      //Inspect Contact Us form preview without input      
      cy.get('#edit-name').type("testing")
      cy.get('#edit-mail').type("testing@testing.com")
      cy.get('#edit-subject-0-value').type("testing")
      cy.get('#edit-message-0-value').should("be.visible") 
      cy.get('#edit-message-0-value').type("testing message") 
      //cy.get('.form-item-captcha-response .field-prefix').invoke('text').then(($span) =>
      //{
       // cy.log($span)
      //  const answer = $span.replace('=', '');
      //  cy.log(eval(answer));
      //  cy.get('#edit-captcha-response').type(eval(answer));
     //   cy.get('#edit-submit').click();
    //  })
      //Inspect Contact Us form preview without input
      cy.get("#edit-submit > span").click();
     // cy.get(".error").should("be.visible"); 
  });
});

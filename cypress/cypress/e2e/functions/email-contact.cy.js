describe("Inspect Contact from email fucntion", () => {
  it("Should click on Contact Us preview button and seeing validation message", () => {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu li a")
      .contains(Cypress.env("contactMenuTitle"))
      .click();  

   // cy.get('.form-item-captcha-response .field-prefix').invoke('text').then(($span) =>
   // {
   //   cy.log($span)
    //  const answer = $span.replace('=', '');
    //  cy.log(eval(answer));
    //  cy.get('#edit-captcha-response').type(eval(answer));
      //cy.get('#edit-submit').click();
    //})
  })
});

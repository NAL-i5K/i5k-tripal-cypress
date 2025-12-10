describe("Inspect Data", () => {
it("Should click the Data link", function() {
  cy.visit(Cypress.env('homeUrl'));
  cy.get("#navbar-collapse .menu li > button.dropdown-toggle").contains(Cypress.env('dataMenuTitle')).click()
  cy.get("#navbar-collapse .menu li .dropdown-menu > li > a").contains(Cypress.env('submitdata')).click()
  cy.get("ul li a").contains(Cypress.env('datasubmissionoverview')).click();
  cy.get("h1.page-header").contains(Cypress.env('datasubmissionoverviewtitle'));
  });  
});
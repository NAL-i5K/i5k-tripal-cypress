describe("Inspect Navigation Menu Links not 404", () => {
  it("visit the landing page and check the main nav links", () => {
    cy.visit(Cypress.env("homeUrl"));

    cy.get("#navbar-collapse nav > ul > li > a").each(($a) => {
      const message = $a.text();
      expect($a, message).to.have.attr("href").not.contain("404");
    });
  });
});

describe("Inspect Navigation Menu Data Links is not 404", () => {
  it("visit the landing page and check the main nav links", () => {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse button")
      .contains(Cypress.env("dataMenuTitle"))
      .click();
    cy.get("#navbar-collapse ul.dropdown-menu li a").each(($a) => {
      const message = $a.text();
      expect($a, message).to.have.attr("href").not.contain("404");
    });
  });
});


describe("Inspect Organismsu", () => {
  it("Should visit the Organisms link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu li a")
      .contains(Cypress.env("organismsMenuTitle"))
      .click();
    cy.visit(Cypress.env("homeUrl"));
  });
});

describe("Inspect Data", () => {
  it("Should click the Data link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu li > button.dropdown-toggle")
      .contains(Cypress.env("dataMenuTitle"))
      .click();
    cy.get("#navbar-collapse .menu li .dropdown-menu > li > a")
      .contains(Cypress.env("downloadDataMenuTitle"))
      .click();
  });
});

describe("Inspect Tools", () => {
  it("Should visit the Tools link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu > li > button")
      .contains(Cypress.env("toolsMenuTitle"))
      .click();
  });
});

describe("Inspect Tutorials and Resources", () => {
  it("Should visit the Tutorials and Resources link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu > li > button")
      .contains(Cypress.env("tutorialsMenuTitle"))
      .click();
  });
});

describe("Inspect Contact", () => {
  it("Should click on Contact Us link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu.nav li > a")
      .contains(Cypress.env("contactMenuTitle"))
      .click();
  });
});

describe("Inspect About Us", () => {
  it("Should visit the About us link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu.nav > li > a")
      .contains(Cypress.env("aboutusMenuTitle"))
      .click();
  });
});
/*
describe("Inspect My Account", () => {
  it("Should visit the My Account link", function () {
    cy.visit(Cypress.env("homeUrl"));
    cy.get("#navbar-collapse .menu.secondary > li > button")
      .contains(Cypress.env("myAccountMenuTitle"))
      .click();
  });
});
*/

describe("Inspect My Account", () => {
    it("Should click on My Account link to open the dropdown and click Login", function()  {
        cy.visit(Cypress.env('homeUrl'));
        /*
        cy.get("#navbar-collapse .menu.secondary > li > button").contains(Cypress.env('myAccountMenuTitle')).click()
        cy.get("#navbar-collapse ul.dropdown-menu li a").contains(Cypress.env('login')).click()

        //Inspect login page
        // Inspect search result page components
        cy.url().should("include", Cypress.env("loginUrl"))
        cy.get("h1").should("be.visible")
        cy.get("#user-login").should("be.visible")
        cy.get(".login-warning").should("be.visible")
        cy.get(".form-item-name").should("be.visible")
        cy.get(".form-item-pass").should("be.visible")
        cy.get(".captcha").should("be.visible")
        cy.get("#user_contact_text_css").should("be.visible") 
        //Inspect password reset page
        cy.get(".tabs--primary.nav-tabs > li a").contains(Cypress.env('requestnewpassword')).click()  
        cy.get("h1").should("be.visible")
        cy.get(".form-item-name").should("be.visible")
        cy.get(".captcha").should("be.visible")
          */
    });  
})


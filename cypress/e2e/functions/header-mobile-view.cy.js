describe("Verify desktop resonsive view on 720px screen", () => {    
    it("Go find the google translate gadget", () => {
        // run these tests as if in a desktop
        // browser with a 720p monitor
        
        cy.viewport(720, 600);
        cy.visit(Cypress.env("homeUrl"));
        //displays full header
        cy.get(".navbar-toggle").should("be.visible");
        cy.get("#navbar-collapse").should("not.be.visible");
    });
});
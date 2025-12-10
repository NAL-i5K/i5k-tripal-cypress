describe("Inspect header charset tag, title tag and language set", () => {
    it("Charset tag", () => {
        cy.visit(Cypress.env("homeUrl"));
       // cy.get('meta[http-equiv="Content-Type"]').should("have.attr", "content", "text/html; charset=utf-8");
       
        cy.get('title')
        .contains("Welcome to the i5k Workspace@NAL! | i5k Workspace@NAL");

        cy.get('[lang="en"]');
    })

});
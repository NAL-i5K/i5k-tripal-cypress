describe("Inspect analysis type", () => {

    
   it('I can see a tab with the group title', function(){
    cy.visit('/' + Cypress.env('analysisTypeLink'));
  
        cy.get('#edit-group-summary').should("be.visible");      
       // cy.get('#edit-group-summary .view-content > div').children().its('length').should('eq', 1)
       // var tab = [
       //     'Summary'
       // ]
  
       // tab.forEach((text) => cy.findAllByText(text).should('be.visible'));
       cy.findByText('Summary').should("be.visible")   

        cy.get('h1').should("be.visible")     

        cy.get('#edit-group-summary > div.panel-heading > div').should('have.length', 1).contains('Summary')
          
        cy.get('#edit-group-summary--content > div > div > table > tbody > tr.field-type.type-chado-additional-type-type-default.table-row > th').then(type=>{
            if(type = 'Analysis') {                               
                cy.findByText('Type').should("be.visible")        
                cy.findByText('Name').should("be.visible")
                cy.findByText('Description').should("be.visible")  
                cy.findByText('Software Name').should("be.visible")
                cy.findByText('Software Version').should("be.visible")
                cy.findByText('Data Source Name').should("be.visible")
                cy.findByText('Organism').should("be.visible")                      
            }
        });
    });   
});
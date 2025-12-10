describe("Inspect genome assembly type", () => {
   it('I can see a tab with the group title', function(){
        cy.visit('/' + Cypress.env('genomeAssemblyTypeLink')); 
       // cy.get('.view-tripal-content-type-toc').should("be.visible");      
       // cy.get('.view-tripal-content-type-toc .view-content > div').children().its('length').should('eq', 1)
      //  var tab = [
      //      'Summary'
      //  ]
  
      //  tab.forEach((text) => cy.findAllByText(text).should('be.visible'));

        cy.get('h1').should("be.visible")     

      //  cy.get('.field-group-tripalpane').should('have.length', 1).contains('Summary')
         
      //  cy.get('.field-group-format-title').then(type=>{
       //     if(type = 'Genome Assembly') {                               
                //cy.findByText('Resource Type').should("be.visible")        
                cy.findAllByText('Name').should("be.visible")
                cy.findByText('Program, Pipeline, Workflow or Method Name').should("be.visible")
                cy.findByText('Program Version').should("be.visible")
                cy.findByText('Data Source Name').should("be.visible")
                cy.findByText('Organism').should("be.visible")
                cy.findByText('Publication').should("be.visible")
                cy.findByText('Description').should("be.visible")               
         //   }
       // });
    });   
});
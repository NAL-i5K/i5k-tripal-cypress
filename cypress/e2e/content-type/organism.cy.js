describe("Inspect organism type", () => {
    it('I can see 4 tabs with the group title', function(){
         cy.visit('/' + Cypress.env('organismTypeLink')); 
        // cy.get('.view-tripal-content-type-toc').should("be.visible");      
        // cy.get('.view-tripal-content-type-toc .view-content > div').children().its('length').should('eq', 4)        
   
       // cy.get(".field-group-format-title").should('be.visible');
         cy.get('h1').should("be.visible")     
        // cy.get('.field-group-tripalpane').should('have.length', 4);
        // cy.get(".tripal_pane-toc-list-item-link").contains('Summary').should("be.visible");
        // cy.get(".tripal_pane-toc-list-item-link").contains('Analysis').should("be.visible");
        // cy.get(".tripal_pane-toc-list-item-link").contains('Assembly Stats').should("be.visible");
        // cy.get(".tripal_pane-toc-list-item-link").contains('Other Information').should("be.visible");
           
        // cy.get('.field-group-format-title').then(type=>{
        //     if(type = 'Organism') {                               
               //  cy.findByText('Resource Type').should("be.visible")
                 cy.findByText('Genus').should("be.visible")
                 cy.findByText('Species').should("be.visible")
                 cy.findByText('Common Name').should("be.visible")
                 cy.findByText('Description').should("be.visible")
                 cy.findByText('Publication').should("be.visible")
                 cy.findByText('Organism Image').should("be.visible")
                 cy.findByText('Image Credit').should("be.visible")                    
                 cy.findAllByText('Name').should("be.visible")
                 cy.findAllByText('Program').should("be.visible")
                // cy.findAllByText('Date Constructed').should("be.visible")
                 cy.findAllByText('Contig N50').should("be.visible")
                 cy.findAllByText('Scaffold N50').should("be.visible")
                 cy.findAllByText('GC Content').should("be.visible")
                 cy.findAllByText('Community Contact').should("be.visible")
                 cy.findAllByText('Links').should("be.visible")                   
           //  }
       //  });
     });   
 });
/*
describe("Inspect organism type", () => {
   it('I can see 4 tabs with the group title', function(){
        cy.visit('/' + Cypress.env('organismTypeLink')); 
        cy.get('.view-tripal-content-type-toc').should("be.visible");      
        cy.get('.view-tripal-content-type-toc .view-content > div').children().its('length').should('eq', 4)        
  
        cy.get(".field-group-format-title").should('be.visible');
        cy.get('h1').should("be.visible")     
        cy.get('.field-group-tripalpane').should('have.length', 4);
        cy.get(".tripal_pane-toc-list-item-link").contains('Summary').should("be.visible");
        cy.get(".tripal_pane-toc-list-item-link").contains('Analysis').should("be.visible");
        cy.get(".tripal_pane-toc-list-item-link").contains('Assembly Stats').should("be.visible");
        cy.get(".tripal_pane-toc-list-item-link").contains('Other Information').should("be.visible");
          
        cy.get('.field-group-format-title').then(type=>{
            if(type = 'Organism') {                               
                cy.findByText('Resource Type').should("be.visible")
                cy.findByText('Genus').should("be.visible")
                cy.findByText('Species').should("be.visible")
                cy.findByText('Common Name').should("be.visible")
                cy.findByText('Description').should("be.visible")
                cy.findByText('Publication').should("be.visible")
                cy.findByText('Organism Image').should("be.visible")
                cy.findByText('Image Credit').should("be.visible")                    
                cy.findAllByText('Name').should("be.visible")
                cy.findAllByText('Program').should("be.visible")
                cy.findAllByText('Date Constructed').should("be.visible")
                cy.findAllByText('Contig N50').should("be.visible")
                cy.findAllByText('Scaffold N50').should("be.visible")
                cy.findAllByText('GC Content').should("be.visible")
                cy.findAllByText('Community Contact').should("be.visible")
                cy.findAllByText('Links').should("be.visible")                   
            }
        });
    });   
});
*/
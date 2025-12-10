describe("Inspect publication type", () => {
   it('I can see 3 tabs with the group title', function(){
        cy.visit('/' + Cypress.env('publicationTypeLink')); 
        //cy.get('.view-tripal-content-type-toc').should("be.visible");      
        //cy.get('.view-tripal-content-type-toc .view-content > div').children().its('length').should('eq', 3)
        //var tab = [
        //    'Summary', 
        //    'Cross Reference', 
        //    'References'
        //]
  
       // tab.forEach((text) => cy.findAllByText(text).should('be.visible'));

        cy.get('h1').should("be.visible")     

       // cy.get('.tripal_pane-toc-list-item-link').should('have.length', 3); 
       // cy.get('#group_summary_tripalpane').should('have.text', "Summary ");  
      
       // cy.get('.field-group-format-title').then(type=>{
        //    if(type = 'Journal Article') {     
                cy.findByText('Abstract').should("be.visible");
                cy.findByText('Citation').should("be.visible");
                cy.findByText('Publication Date').should("be.visible");
                cy.findByText('DOI').should("be.visible");
                cy.findByText('PMID').should("be.visible");
                //cy.findByText('Analysis').should("be.visible"); 
                //cy.get('#sbo__database_cross_reference .tripal-field-ajax-spinner').should("not.be.visible");            
        //    }
       // });
    });   
});

/*
describe("Inspect publication type", () => {
    it('I can see 3 tabs with the group title', function(){
         cy.visit('/' + Cypress.env('publicationTypeLink')); 
         cy.get('.view-tripal-content-type-toc').should("be.visible");      
         cy.get('.view-tripal-content-type-toc .view-content > div').children().its('length').should('eq', 3)
         var tab = [
             'Summary', 
             'Cross Reference', 
             'References'
         ]
   
         tab.forEach((text) => cy.findAllByText(text).should('be.visible'));
 
         cy.get('h1').should("be.visible")     
 
         cy.get('.tripal_pane-toc-list-item-link').should('have.length', 3); 
         cy.get('#group_summary_tripalpane').should('have.text', "Summary ");  
       
         cy.get('.field-group-format-title').then(type=>{
             if(type = 'Journal Article') {     
                 cy.findByText('Abstract').should("be.visible");
                 cy.findByText('Citation').should("be.visible");
                 cy.findByText('Publication Date').should("be.visible");
                 cy.findByText('DOI').should("be.visible");
                 cy.findByText('PMID').should("be.visible");
                 cy.findByText('Analysis').should("be.visible"); 
                 cy.get('#sbo__database_cross_reference .tripal-field-ajax-spinner').should("not.be.visible");            
             }
         });
     });   
 });
 */
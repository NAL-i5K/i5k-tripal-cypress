describe("Inspect Data", () => {
    it("Should click the Data link", function () {
      cy.visit(Cypress.env("homeUrl"));
      cy.get("#navbar-collapse .menu li > button.dropdown-toggle")
        .contains(Cypress.env("dataMenuTitle"))
        .click();
      cy.get("#navbar-collapse .menu li .dropdown-menu > li > a")
        .contains(Cypress.env("downloadDataMenuTitle"))
        .click(); 

      cy.get("#filebrowser-table").should("be.visible");
      cy.findAllByText("aettum-(Aethina_tumida)").should("be.visible");
 

      cy.window().document().then(function (doc) {
        doc.addEventListener('click', () => {
          setTimeout(function () { doc.location.reload() }, 50000)
      })

      cy.findAllByText('aettum-(Aethina_tumida)').click()  
      cy.findAllByText('icAetTumi1.1').click()  
      cy.findAllByText('5.Other files').click()  
      cy.findAllByText('GC Content').click()  
      cy.findAllByText('GCF_024364675.1_icAetTumi1.1_genomic.fna.gc.bigwig.gz').click() 
      cy.verifyDownload('GCF_024364675.1_icAetTumi1.1_genomic.fna.gc.bigwig.gz', { timeout: 1250000, interval: 600 });
      cy.log('**confirm downloaded ZIP**')    
      
      
    //  cy.findAllByText('GCF_001937115.1_Atum_1.0_genomic.fna.gz').click()  
    //  cy.verifyDownload('GCF_001937115.1_Atum_1.0_genomic.fna.gz', { timeout: 25000, interval: 600 });
    //  cy.log('**confirm downloaded ZIP**')       
    });
  }) 
});
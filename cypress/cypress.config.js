const { defineConfig } = require('cypress')
const {downloadFile} = require('cypress-downloadfile/lib/addPlugin')
const { verifyDownloadTasks } = require('cy-verify-downloads');
module.exports = defineConfig({
  projectId: '9c9pci',
  // setupNodeEvents can be defined in either
  // the e2e or component configuration
  e2e: {
    setupNodeEvents(on, config) {
         on('task', {downloadFile});     
         on('task', verifyDownloadTasks);
     },
    // implement node event listeners here
    baseUrl: 'https://i5k.nal.usda.gov/',
    env: {
      siteBranding: 'i5k Workspace@NAL',
      homeUrl: '/',
      homeMenuTitle: 'Home',
      organismsMenuTitle: 'Organisms',
      dataMenuTitle: 'Data',
      downloadDataMenuTitle: 'Download data',
      submitdata: 'Submit Data',
      datasubmissionoverview: 'Data submission overview',
      datasubmissionoverviewtitle: 'Data Submission Overview',
      tutorialsMenuTitle: 'Tutorials and Resources',
      toolsMenuTitle: 'Tools',
      aboutusMenuTitle: 'About us',
      myAccountMenuTitle: 'My Account ',
      contactMenuTitle: 'Contact', 
      nalHomeUrl: 'https://www.nal.usda.gov',
      latestNewsTitle: 'Latest News',
      nalHomeTitle: 'USDA.gov',  
      searchkeyword: 'cimex',
      searchresultkeyword: 'Cimex',
      headersearchkeyword: 'protein',
      headersearchresultkeyword: 'Protein',
      searchresults: 'Search results',
      menuItems: '1',
      preview: 'Preview',
      speciesoverview: 'Species Overview',
      organismoverview: 'Organism Overview',
      login: 'Login',
      loginUrl: 'login',
      requestnewpassword: 'Request new password',
      password: 'password',
      selectlanguage: 'Select Language',
      en: 'en',
      es: 'es',
      spanish: 'Spanish',
      organismTypeLink: 'bio_data/836548',
      genomeAssemblyTypeLink: 'bio_data/836690', //bio_data/836690
      genomeAnnotationTypeLink: 'bio_data/836689', //bio_data/836689
      analysisTypeLink: 'content/laodelphax-striatellus-snp-detection-asm333518v2-variant-alignmentv114-5-2019',
      publicationTypeLink: 'Publication/836876',
      geneTypeLink: 'bio_data/38781',
      mRNATypeLink: 'bio_data/393013',
      organismType: 'Organism',
      genomeAssemblyType: 'Genome Assembly',
      genomeAnnotationType: 'Genome Annotation',
      analysisType: 'Analysis',
      publicationType: 'Journal Article',
      geneType: 'Gene',
      mRNAType: 'mRNA'
    }
  }
  
});


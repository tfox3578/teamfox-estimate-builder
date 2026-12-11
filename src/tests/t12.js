global.window={};require('../app/template.js');const T=global.window.TEMPLATES;delete global.window;const JSZip=require('jszip');const E=require('../app/engine.js');
const q=s=>{const r=E.quickParse(s);return JSON.stringify({d:r.discount,p:r.projectNumber,n:r.sections.length})};
console.log(q("A B\nProject Notes: call before\nProject # 2612-1WTR\nKitchen $100.00\n- x\nSelf-Pay Discount*: ($106.63)"));
console.log(q("A B\nKitchen $100.00\nSelf-Pay Discount (10%)*: -$100\n*Discount Terms and Conditions: blah"));
console.log(q("A B\nKitchen $100.00\nDiscount: 10%\nDiscount terms and conditions apply"));
console.log(E.money(-50), E.money(-0.001), E.money(1234.5));
(async()=>{const d={customer:{name:'Bad\u000bName\u0001 & Co',address1:'x',address2:'y'},projectNumber:'1',projectType:'Water Mitigation Services',sections:[{kind:'room',title:'R',cost:100,items:['a\u000bb']}],taxRate:6.625,discount:{type:'percent',value:0}};
const r=await E.fill(Buffer.from(T.water.b64,'base64'),d,JSZip);const z=await JSZip.loadAsync(r.file);const x=await z.file('word/document.xml').async('string');console.log('ctrl chars left:',/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(x));const c=await z.file('docProps/core.xml')?.async('string');console.log('core:',c&&c.match(/<dc:creator>[^<]*|<cp:lastModifiedBy>[^<]*/g));})();

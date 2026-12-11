global.window={};require('../app/template.js');const T=global.window.TEMPLATES;delete global.window;const JSZip=require('jszip');const E=require('../app/engine.js');
const sec=c=>({kind:'room',title:'R',cost:c,items:['x']});
const base=(secs,disc,tax)=>({sections:secs,taxRate:tax,discount:{type:'percent',value:disc}});
let t=E.calc(base([sec(1052)],0,6.625),'post');console.log('tax 1052:',t.tax,'(want 69.7)');
t=E.calc(base([sec(1280.15)],10,0),'post');console.log('disc 1280.15:',t.discount,'(want 128.02)');
t=E.calc(base([sec(100.005),sec(100.005),sec(100.005)],0,0),'post');console.log('3x100.005 subtotal',t.subtotal,'(want 300.03)');
t=E.calc(base([sec('1,234.50')],0,0),'post');console.log('comma cost',t.subtotal);
// brute force half-cent rounding check
let bad=0;for(let c=100000;c<200000;c+=7){const x=c/100;const tx=E.calc(base([sec(x)],0,6.625),'post').tax;const exact=Math.round(c*66.25+1e-9)/1000/100; const want=Math.floor(c*6625/100000+0.5)/100; if(Math.abs(tx-want)>0.001)bad++;}console.log('tax rounding misses',bad);
const q=E.quickParse("John Smith\n1 Oak\nFreehold, NJ\nProject # 1\nKitchen $1,000.00\n- a\nSubtotal: $1,000.00\nSelf-Pay Discount: 10%\nDiscounted Total: $950.00");console.log('quickParse discount',JSON.stringify(q.discount),'items',JSON.stringify(q.sections.map(s=>s.items)));
(async()=>{const d={customer:{name:'O\'Brien & Smith',address1:'306 Monmouth Road,',address2:'Millstone, NJ 08510'},projectNumber:'1',projectType:'Water Mitigation Services',sections:[sec(100)],taxRate:6.625,discount:{type:'percent',value:0},office:'nw'};
const r=await E.fill(Buffer.from(T.water.b64,'base64'),d,JSZip);const x=await (await JSZip.loadAsync(r.file)).file('word/document.xml').async('string');const tx=x.replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'');const i=tx.indexOf('Prepared For');console.log('customer block:',JSON.stringify(tx.slice(i,i+80)),'| letterhead NW:',tx.includes('Northwest Bergen #12184'));})();

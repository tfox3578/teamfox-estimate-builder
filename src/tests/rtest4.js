const TD=process.env.TRAIN_DIR||require('path').join(__dirname,'..','..','train');const TJ=JSON.parse(require('fs').readFileSync(TD+'/tests.json'));
const X=require('../app/xact.js');const {pdfText}=require('./xtest.js');
(async()=>{let bad=0;for(const n of TJ.tieout){const p=X.parseXact(await pdfText(TD+'/'+n+'_xact.pdf'));const b=X.build(p,{});if(Math.abs(b.subtotal-b.xact.pre)>0.005)bad++;
 for(const s of b.sections.filter(s=>s.kind==='room')){const w=s.items.filter(x=>/anti-?microbial/i.test(x));if(w.length)console.log(n.padEnd(11),s.title.padEnd(14),w.join(' | '),' calc:',s.src.filter(i=>/^GRMB/.test(i.sel)).map(i=>i.calc).join(','));}}
 const p=X.parseXact(await pdfText(TD+'/'+TJ.hills+'_xact.pdf'));const b=X.build(p,{});X.applyBullets(b,{rooms:[{room:'Bathroom',bullets:['Dehumidifier','Apply antimicrobial to all accessible surfaces','Seal exposed framing/subfloor with anti-microbial encapsulant']}]});
 console.log('\nClaude answer after rules:',b.sections.find(s=>s.kind==='room').items.join(' | '));console.log('mismatches',bad);})();

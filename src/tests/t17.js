// Credit card fee by office: 3% Freehold, 2.5% North, always "will include", never "may include".
global.window={};require('../app/template.js');const T=global.window.TEMPLATES;delete global.window;
const JSZip=require('jszip'),E=require('../app/engine.js');
const WITH_FEE=['water','mold','hvac','wtd'];
(async()=>{let bad=0;for(const k of Object.keys(T))for(const office of ['fh','nw']){
  const d={office,customer:{name:'Test Customer',address1:'1 Test Street',address2:'Testville, NJ 07000'},projectNumber:'1',projectType:'x',sections:[{kind:'room',title:'Kitchen',cost:100,items:['a']}],taxRate:6.625,discountPct:0,workDays:3};
  const r=await E.fill(Buffer.from(T[k].b64,'base64'),d,JSZip);
  if(process.env.OUT)require('fs').writeFileSync(`${process.env.OUT}/${k}-${office}.docx`,r.file);
  const x=(await (await JSZip.loadAsync(r.file)).file('word/document.xml').async('string')).replace(/<[^>]+>/g,'');
  const fees=[...x.matchAll(/(\w+) include a ([\d.]+%) fee for credit card charges/g)].map(m=>m[1]+' '+m[2]);
  const want=WITH_FEE.includes(k)?['will '+(office==='nw'?'2.5%':'3%')]:[];
  const ok=JSON.stringify(fees)===JSON.stringify(want)&&x.includes('35% fee');
  if(!ok)bad++;console.log(ok?'ok ':'BAD',k,office,fees.join(', ')||'(no card fee line)');}
console.log('mismatches',bad);process.exit(bad?1:0);})();

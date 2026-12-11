const fs=require('fs');const pdfjs=require('pdfjs-dist/legacy/build/pdf.js');const X=require('../app/xact.js');
async function pdfText(path){const pdf=await pdfjs.getDocument({data:new Uint8Array(fs.readFileSync(path)),isEvalSupported:false}).promise;const pages=[];
 for(let i=1;i<=pdf.numPages;i++){const pg=await pdf.getPage(i);const tc=await pg.getTextContent();const rows=new Map();
  for(const it of tc.items){if(!it.str||!it.str.trim())continue;const y=Math.round(it.transform[5]/2.5);if(!rows.has(y))rows.set(y,[]);rows.get(y).push({x:it.transform[4],w:it.width,s:it.str});}
  const lines=[...rows.entries()].sort((a,b)=>b[0]-a[0]).map(([,arr])=>{arr.sort((a,b)=>a.x-b.x);let out='',end=null;for(const r of arr){if(end!=null)out+=(r.x-end>12?'   ':' ');out+=r.s;end=r.x+r.w;}return out;});pages.push(lines.join('\n'));}
 return pages.join('\n\n');}
module.exports={pdfText};
if(require.main===module)(async()=>{
 const T=JSON.parse(fs.readFileSync('train.json'));
 for(const n of Object.keys(T)){const txt=await pdfText(`train/${n}_xact.pdf`);const p=X.parseXact(txt);
  const smg=/Specialty Cleaning for Suspect|Specialty Cleaning &/.test(T[n].f.type||'');
  const b=X.build(p,{generalList:smg?'smg':'water'});
  const f=T[n].f;const disc=!!f['Self-Pay Discount*'];
  const ok=b.xact&&Math.abs(b.subtotal-b.xact.pre)<0.01;
  console.log(`\n=== ${n} ${p.est} | ${p.insured} | ${p.address1}, ${p.address2} | items=${p.items.length} | sum=${b.subtotal} xact=${b.xact&&b.xact.pre} ${ok?'TIES':'MISMATCH'} | mold=${b.mold}`);
  const fin=new Map(f.sections.map(s=>[s.title.toLowerCase().slice(0,14),s]));
  for(const s of b.sections){const fs_=[...fin.values()].find(x=>x.title.toLowerCase().replace(/\s/g,'').startsWith(s.title.toLowerCase().replace(/\s/g,'').slice(0,6)));
   console.log(`  ${s.kind.padEnd(7)} ${s.title.padEnd(24)} ${String(s.cost).padStart(9)}  final=${fs_?fs_.cost:'-'} ${!disc&&fs_&&Math.abs(fs_.cost-s.cost)<0.01?'✓':''}`);
   if(s.kind==='general'&&s.title==='General Project Items'){const fb=fs_?fs_.items.map(x=>x.replace(/\s+/g,' ').replace('Una ected','Unaffected')):[];const miss=fb.filter(x=>!s.items.includes(x)), extra=s.items.filter(x=>!fb.includes(x));console.log(`      gen bullets: ${s.items.length}  missing=${JSON.stringify(miss)} extra=${JSON.stringify(extra)}`);}
   if(s.unknown&&s.unknown.length)console.log('      unknown:',s.unknown.join(' | '));}
 }})();

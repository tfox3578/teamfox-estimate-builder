// Usage: node templates/edit_template_text.js <templateKey> "<old text>" "<new text>"
const fs=require('fs'),path=require('path'),JSZip=require('jszip');
const F=path.join(__dirname,'..','app','template.js');
const [key,oldT,newT]=process.argv.slice(2);
global.window={};eval(fs.readFileSync(F,'utf8'));
(async()=>{
  const t=window.TEMPLATES[key];
  const z=await JSZip.loadAsync(t.b64,{base64:true});
  const x=await z.file('word/document.xml').async('string');
  const n=x.split(oldT).length-1;
  if(n!==1) throw new Error(`expected 1 match in ${key}, found ${n}`);
  z.file('word/document.xml',x.replace(oldT,newT));
  t.b64=await z.generateAsync({type:'base64',compression:'DEFLATE'});
  fs.writeFileSync(F,'window.TEMPLATES='+JSON.stringify(window.TEMPLATES)+';');
  console.log('updated',key);
})();

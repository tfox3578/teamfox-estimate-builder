# Builds the team version: src/dist/Self Pay Estimate Builder.html (single offline file) and the GitHub Pages site at the repo root.
# Usage: cd src && npm ci && python3 build.py
# (was: Builds a single-file, offline version of the Self Pay Estimate Builder (no Claude, no connectors).)
import re, pathlib, json
SRC=pathlib.Path(__file__).resolve().parent; REPO=SRC.parent
A=SRC/'app'; N=SRC/'node_modules'  # run `npm ci` in src/ first
s=(A/'index.html').read_text()
def js(p): return '<script>\n'+pathlib.Path(p).read_text().replace('</script','<\\/script')+'\n</script>'
libs={
 '<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>': N/'jszip/dist/jszip.min.js',
 '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>': N/'pdfjs-dist/build/pdf.min.js',
 '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"></script>': N/'pdfjs-dist/build/pdf.worker.min.js',
 '<script src="engine.js"></script>': A/'engine.js',
 '<script src="xact.js"></script>': A/'xact.js',
 '<script src="template.js"></script>': A/'template.js',
}
for tag,p in libs.items():
    assert s.count(tag)==1, tag
    s=s.replace(tag, js(p))
def rep(a,b):
    global s
    assert s.count(a)==1, a[:70]; s=s.replace(a,b)
# no Claude in the standalone app
rep("(async()=>{ try{ sampleFn = await window.claude?.use?.('sample'); }catch(e){} })();","// standalone: bullets come from the built-in rules only")
rep("(async()=>{ try{ downloads=await window.claude?.use?.('downloads'); }catch(e){} })();","// standalone: plain browser download")
rep("(async()=>{ try{ mcp=await window.claude?.use?.('mcp'); }catch(e){} if(mcp){ $('saveBtn').hidden=false; } })();","// standalone: no SharePoint saving; download and drop the file in the job folder")
rep("""    if(!downloads){msg.className='msg err';msg.textContent='Downloads are not available in this view. Open this page on claude.ai to download.';btn.disabled=false;return;}
    const res=await downloads.save({filename:fname(d),data:r.file});
    msg.className='msg ok'; msg.textContent=res.status==='delivered'?'Sent.':'Downloaded. Open it in Word to review and save to the job folder.';""",
"""    const url=URL.createObjectURL(r.file); const a=document.createElement('a'); a.href=url; a.download=fname(d); document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
    msg.className='msg ok'; msg.textContent='Downloaded '+fname(d)+'. Open it in Word to review, then save it to the customer\\'s job folder.';""")
rep("} else if(!sampleFn) claudeNote=' Room wording uses the built-in table.';","}")
rep("""<button class="btn" id="dlBtn" type="button" style="width:100%;margin-top:10px">""","""<button class="btn pri" id="dlBtn" type="button" style="width:100%;margin-top:10px">""")
s=s.replace("PDF reader did not load. Check your connection and reload.","PDF reader did not load. Reload the page.")
s=s.replace('<title>Self Pay Estimate Builder</title>','<title>Self Pay Estimate Builder (Team)</title>')
# version badge = release date as MMDD.YYYY (e.g. 1210.2026)
import datetime, zoneinfo
VER=datetime.datetime.now(zoneinfo.ZoneInfo('America/New_York')).strftime('%m%d.%Y')
# app icon: drawn from src/icon/icon.svg (needs cairosvg); the PNGs are committed, so a build without cairosvg reuses them
ICON=SRC/'icon'
try:
    import cairosvg
    full=(ICON/'icon.svg').read_text()
    # rounded corners for tabs, shortcuts and installed apps; square full-bleed copies for iPhone and maskable (the device rounds those itself)
    rounded=full.replace('<rect width="512" height="512" fill=','<rect width="512" height="512" rx="112" fill=',1)
    assert rounded!=full
    for n in (512,192,64): cairosvg.svg2png(bytestring=rounded.encode(),write_to=str(ICON/('app-icon-%d.png'%n)),output_width=n,output_height=n)
    cairosvg.svg2png(bytestring=full.encode(),write_to=str(ICON/'app-icon-180.png'),output_width=180,output_height=180)
    cairosvg.svg2png(bytestring=full.encode(),write_to=str(ICON/'app-icon-maskable-512.png'),output_width=512,output_height=512)
except ImportError: print('cairosvg not installed: using the committed icon PNGs')
import base64
s=s.replace('<head>','<head>\n<link rel="icon" type="image/png" href="data:image/png;base64,'+base64.b64encode((ICON/'app-icon-64.png').read_bytes()).decode()+'">',1)
# build code: 6 letters/numbers from a hash of the page contents, so any change gives a new code
import hashlib
h=int(hashlib.sha256(re.sub(r'<pre id="clogText">.*?</pre>','',re.sub(r'<button type="button" class="ver" id="ver"[^>]*>.*?</button>','',s,flags=re.S),flags=re.S).encode()).hexdigest(),16)
AL='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; BUILD=''
for _ in range(6): BUILD+=AL[h%len(AL)]; h//=len(AL)
s=re.sub(r'(<button type="button" class="ver" id="ver"[^>]*>)Version [0-9.]+(</button>)', r'\g<1>Version '+VER+' · Build '+BUILD+r'\g<2>', s)
# clicking the version opens the changelog, embedded so it works offline
import html as _h
CL=(SRC/'changelog.txt').read_text()
s=re.sub(r'<pre id="clogText">.*?</pre>', lambda m:'<pre id="clogText">'+_h.escape(CL)+'</pre>', s, flags=re.S)
assert 'Build '+BUILD in s
(SRC/'dist').mkdir(exist_ok=True); open(SRC/'dist'/'last_build.txt','w').write(VER+' '+BUILD)
# offline file: no web fonts (falls back to the system font instantly)
s=re.sub(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\n?','',s)
s=re.sub(r'<link href="https://fonts\.googleapis\.com/[^"]*" rel="stylesheet">\n?','',s)
assert 'fonts.googleapis' not in s
assert 'cdnjs' not in s
# team versions know their own build so they can spot a newer one (not part of the build hash)
s=s.replace('<head>','<head>\n<script>window.SPE_VERSION='+json.dumps(VER)+';window.SPE_BUILD='+json.dumps(BUILD)+';</script>',1)
out=SRC/'dist'/'Self Pay Estimate Builder.html'; out.write_text(s)
# ---- GitHub Pages site (installable app) ----
SITE=REPO  # GitHub Pages serves the repo root
if SITE.exists():
    head_add=('<meta name="robots" content="noindex, nofollow">\n'
              '<link rel="manifest" href="manifest.webmanifest">\n'
              '<meta name="theme-color" content="#F26F21">\n'
              '<link rel="apple-touch-icon" href="app-icon-180.png">')
    site=s.replace('<meta charset="utf-8">','<meta charset="utf-8">\n'+head_add,1)
    assert 'noindex' in site
    (SITE/'index.html').write_text(site)
    (SITE/'version.json').write_text(json.dumps({'version':VER,'build':BUILD})+'\n')
    (SITE/'robots.txt').write_text('User-agent: *\nDisallow: /\n')
    (SITE/'.nojekyll').write_text('')
    (SITE/'changelog.txt').write_text(CL)
    (SITE/'manifest.webmanifest').write_text(json.dumps({
        'name':'Self Pay Estimate Builder','short_name':'Estimate Builder','start_url':'./','scope':'./',
        'display':'standalone','background_color':'#ffffff','theme_color':'#F26F21',
        'description':'SERVPRO Team Fox self pay estimate builder',
        'icons':[{'src':'app-icon-192.png','sizes':'192x192','type':'image/png','purpose':'any'},{'src':'app-icon-512.png','sizes':'512x512','type':'image/png','purpose':'any'},{'src':'app-icon-maskable-512.png','sizes':'512x512','type':'image/png','purpose':'maskable'}]},indent=2)+'\n')
    (SITE/'sw.js').write_text('''// Offline support: always try the network first (so updates arrive right away), fall back to the last copy when offline.
const CACHE='spe-%s';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','index.html','manifest.webmanifest','app-icon-192.png','app-icon-512.png','app-icon-180.png','app-icon-maskable-512.png'])));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET'||new URL(r.url).origin!==location.origin) return;
  if(r.url.includes('version.json')) return; // always live
  e.respondWith(fetch(r).then(res=>{ if(res.ok){ const cp=res.clone(); caches.open(CACHE).then(c=>c.put(r,cp)); } return res; })
    .catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('index.html'))));
});
''' % BUILD)
    # app icon: drawn from src/icon/icon.svg (needs cairosvg); the PNGs are committed, so a build without cairosvg reuses them
    for f in ('app-icon-512.png','app-icon-192.png','app-icon-180.png','app-icon-maskable-512.png'): (SITE/f).write_bytes((ICON/f).read_bytes())
    for old in ('icon-192.png','icon-512.png'):
        if (SITE/old).exists(): (SITE/old).unlink()
    print('site written to',SITE)
print(out, len(s)//1024, 'KB', VER, BUILD)

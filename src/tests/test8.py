import asyncio, zipfile, re
import os
TRAIN=os.environ.get('TRAIN_DIR',os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','train'))
import json as _j; TJ=_j.load(open(os.path.join(TRAIN,'tests.json')))  # job names live with the training PDFs, not in the repo
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(accept_downloads=True); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20'))
        await pg.set_input_files('#pdfIn',TRAIN+'/'+TJ['water']+'_xact.pdf')
        await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
        await pg.fill('#wDays','0.4'); await pg.click('#dlBtn'); await pg.wait_for_timeout(200); print('0.4 ->', await pg.text_content('#dlMsg'))
        await pg.set_input_files('#pdfIn',{'name':'bad.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4 junk'}); await pg.wait_for_timeout(1500)
        print('bad pdf keeps check box:', await pg.is_visible('#chk'))
        await pg.fill('#draft',"Pat Lee\n5 Elm\nFreehold, NJ\nProject # 26-300-ODOR\nProject Type: Suspect Microbial Remediation/Specialty Cleaning\n\nLiving Room $1,500.00\n- Deodorize")
        await pg.click('#fillBtn'); await pg.wait_for_timeout(400)
        print('typed draft: check box visible', await pg.is_visible('#chk'), '| mold box', await pg.is_visible('#moldBox'), '|', await pg.text_content('#tplNote'))
        await pg.fill('#wDays','3')
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        dl=await d.value; await dl.save_as('/tmp/odor.docx'); z=zipfile.ZipFile('/tmp/odor.docx')
        import xml.dom.minidom as md
        for n in z.namelist():
            if n.endswith('.xml') or n.endswith('.rels'): md.parseString(z.read(n))
        print('odor docx well-formed, days:', re.search(r'continue to work for[^.]{0,15}', re.sub(r'<[^>]+>','',z.read('word/document.xml').decode())).group(0))
        print('errors',errs); await b.close()
asyncio.run(main())

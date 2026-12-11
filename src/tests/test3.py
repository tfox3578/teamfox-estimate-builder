import asyncio, zipfile, re
import os
TRAIN=os.environ.get('TRAIN_DIR',os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','train'))
import json as _j; TJ=_j.load(open(os.path.join(TRAIN,'tests.json')))  # job names live with the training PDFs, not in the repo
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(accept_downloads=True)
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20'))
        await pg.set_input_files('#pdfIn',TRAIN+'/'+TJ['bid']+'_xact.pdf')
        await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
        for off in ['fh','nw']:
            await pg.click('label[for=%s]'%('offNw' if off=='nw' else 'offFh')); await pg.wait_for_timeout(300)
            prev=await pg.evaluate("[...document.querySelectorAll('li')].map(l=>l.textContent).filter(t=>/kaivac|pressure wash/i.test(t))")
            if await pg.is_visible('#moldBox'): await pg.click('#mNo')
            await pg.fill('#wDays','3')
            async with pg.expect_download() as d: await pg.click('#dlBtn')
            dl=await d.value; path='/tmp/h_%s.docx'%off; await dl.save_as(path)
            t=re.sub(r'<[^>]+>',' ',zipfile.ZipFile(path).read('word/document.xml').decode())
            print(off,'preview:',prev,'| doc kaivac:','Kaivac 2-in-1 system' in t,'| pressure:','Pressure washing of floor area' in t)
        print('errors',errs); await b.close()
asyncio.run(main())

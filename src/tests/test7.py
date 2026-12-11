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
        await pg.click('#dlBtn'); await pg.wait_for_timeout(300); print('no days ->', await pg.text_content('#dlMsg'))
        await pg.fill('#wDays','3'); await pg.wait_for_timeout(150); print('note:', await pg.text_content('#wDaysNote'))
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        dl=await d.value; await dl.save_as('/tmp/d.docx'); t=re.sub(r'<[^>]+>','',zipfile.ZipFile('/tmp/d.docx').read('word/document.xml').decode())
        print('docx:', re.search(r'continue to work for[^.]{0,20}\.',t).group(0))
        await pg.select_option('#tplSel','hvac'); await pg.fill('#wDays',''); await pg.wait_for_timeout(150); print('hvac note:', await pg.text_content('#wDaysNote'))
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        print('hvac download ok without days'); await pg.click('#clearBtn'); print('after start over days:', repr(await pg.input_value('#wDays')))
        print('errors',errs); await b.close()
asyncio.run(main())

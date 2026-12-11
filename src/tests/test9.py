# New code flag: a job with codes that have no rule shows the yellow list; a fully known job and Start over hide it.
import asyncio, os, json
TRAIN=os.environ.get('TRAIN_DIR',os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','train'))
TJ=json.load(open(os.path.join(TRAIN,'tests.json')))
from playwright.async_api import async_playwright
async def fill(pg,name):
    await pg.evaluate("document.getElementById('fillMsg').textContent=''")
    await pg.set_input_files('#pdfIn',TRAIN+'/'+name+'_xact.pdf')
    await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20'))
        await fill(pg,TJ['bid'])
        print('special job flag shown:', await pg.is_visible('#newBox'), '|', (await pg.text_content('#newBox'))[:160])
        await fill(pg,TJ['water'])
        print('known job flag shown:', await pg.is_visible('#newBox'))
        await fill(pg,TJ['bid']); await pg.click('#clearBtn')
        print('after start over shown:', await pg.is_visible('#newBox'))
        print('errors', errs); await b.close()
asyncio.run(main())

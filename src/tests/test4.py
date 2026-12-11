import asyncio, zipfile, re
import os
TRAIN=os.environ.get('TRAIN_DIR',os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','train'))
import json as _j; TJ=_j.load(open(os.path.join(TRAIN,'tests.json')))  # job names live with the training PDFs, not in the repo
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(accept_downloads=True); pg=await ctx.new_page()
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20'))
        print('fonts link:', await pg.evaluate("!!document.querySelector('link[href*=googleapis]')"))
        await pg.select_option('#tplSel','hvac'); await pg.fill('#dVal','15')
        await pg.set_input_files('#pdfIn',TRAIN+'/'+TJ['mold2']+'_xact.pdf')
        await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
        print('after PDF -> tpl', await pg.input_value('#tplSel'), 'disc', await pg.input_value('#dVal'), '|', await pg.text_content('#chk'))
        if await pg.is_visible('#moldBox'): await pg.click('#mYes')
        await pg.fill('#wDays','3')
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        dl=await d.value; await dl.save_as('/tmp/t1.docx'); print('dl', dl.suggested_filename)
        await pg.reload(); print('reload keeps job:', await pg.input_value('#cName'))
        await pg.select_option('#tplSel','hvac'); await pg.click('#clearBtn')
        print('start over -> tpl', await pg.input_value('#tplSel'), 'disc', await pg.input_value('#dVal'), 'name', repr(await pg.input_value('#cName')), 'dlmsg', repr(await pg.text_content('#dlMsg')))
        await pg.set_input_files('#pdfIn',TRAIN+'/'+TJ['mold']+'_xact.pdf')
        await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
        print('second PDF:', await pg.input_value('#cName'), '|', await pg.text_content('#chk'))
        # typed draft
        await pg.click('#clearBtn')
        await pg.fill('#draft',"Mary O'Brien & Co\n1 Oak Ln\nFreehold, NJ 07728\nProject # 2612-9WTR\nProject Type: Water Mitigation Services\n\nKitchen $1,000.00\n- Dehumidifier\nSelf-Pay Discount: 10%\nDiscounted Total: $958.50")
        await pg.click('#fillBtn'); await pg.wait_for_timeout(500)
        print('draft:', await pg.text_content('#fillMsg'), 'disc', await pg.input_value('#dVal'))
        p2=await ctx.new_page(); await p2.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20')); print('new tab sees last customer:', repr(await p2.input_value('#cName')))
        # water job must not show the mold question
        await pg.click('#clearBtn'); await pg.set_input_files('#pdfIn',TRAIN+'/'+TJ['water']+'_xact.pdf')
        await pg.wait_for_function("/Filled/.test(document.getElementById('fillMsg').textContent)",timeout=60000)
        print('water job mold box visible:', await pg.is_visible('#moldBox'), '| type', await pg.input_value('#pType'), '| tpl note', await pg.text_content('#tplNote'))
        # stale check box
        c0=await pg.text_content('#chk')
        first=await pg.query_selector('.sec input[inputmode=decimal], .sec input.cost')
        print('check box before:', c0[:40])
        # general cleaning
        await pg.select_option('#tplSel','gc'); await pg.wait_for_timeout(200); print('gc note:', await pg.text_content('#tplNote'))
        await pg.fill('#wDays','3')
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        dl=await d.value; await dl.save_as('/tmp/gc_ui.docx'); t=re.sub(r'<[^>]+>',' ',zipfile.ZipFile('/tmp/gc_ui.docx').read('word/document.xml').decode())
        print('gc docx: general cleaning lang', 'general cleaning, specialty cleaning and odor removal' in t, '| mold words', bool(re.search(r'mold|remediation|Indoor Environmental', t, re.I)))
        await pg.fill('#pNum','2612-555GC'); await pg.select_option('#tplSel','auto'); await pg.fill('#pType','Water Mitigation Services'); await pg.wait_for_timeout(200); print('auto with GC number:', await pg.text_content('#tplNote'))
        print('errors',errs); await b.close()
asyncio.run(main())

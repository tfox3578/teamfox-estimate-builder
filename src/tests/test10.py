# Notes with line breaks: each line is its own paragraph in the right column; an empty line stays as a blank line.
import asyncio, zipfile, re, os
from playwright.async_api import async_playwright
N1='Note: Customer must order and supply a 16\' Storage Container for pack out which remains in driveway.'
N2='Note: Pack back does not include unpacking boxes, they are left in the room desired.'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(accept_downloads=True); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto('file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','Self Pay Estimate Builder.html')).replace(' ','%20'))
        await pg.fill('#draft',"Sam Test\n1 Main St\nFreehold, NJ 07728\nProject # 26-999-WTR\n\nLiving Room $1,000.00\n- Remove carpet")
        await pg.click('#fillBtn'); await pg.wait_for_timeout(400)
        nt=pg.locator('textarea.note').last
        await nt.fill(N1+'\n\n'+N2); await pg.fill('#wDays','3')
        print('preview keeps lines:', '\n\n' in (await pg.locator('.nt').last.text_content()))
        async with pg.expect_download() as d: await pg.click('#dlBtn')
        dl=await d.value; await dl.save_as('/tmp/notes.docx'); x=zipfile.ZipFile('/tmp/notes.docx').read('word/document.xml').decode()
        i=x.find('Storage Container'); seg=x[x.rfind('<w:tc>',0,i):x.find('</w:tc>',i)]
        paras=[re.sub(r'<[^>]+>','',p) for p in re.findall(r'<w:p[ >].*?</w:p>',seg)]
        print('right column paragraphs:', paras)
        print('ok', paras==[N1,'',N2])
        print('errors',errs); await b.close()
asyncio.run(main())

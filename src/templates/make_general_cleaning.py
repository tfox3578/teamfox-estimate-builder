# Builds the General Cleaning template from "Estimate, limited to cleaning" by rewriting the mold language.
import zipfile, re, sys, html
SRC='/home/claude/gc/orig.dotx.docx'; OUT='/home/claude/gc/general_cleaning.docx'
z=zipfile.ZipFile(SRC); doc=z.read('word/document.xml').decode()
def ptext(p): return html.unescape(''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>',p)))
def esc(s): return s.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')
def set_text(p, new):
    runs=list(re.finditer(r'<w:r[ >](?:(?!</w:r>).)*?</w:r>',p,re.S))
    trs=[r for r in runs if re.search(r'<w:t[ >]',r.group(0))]
    # keep leading runs whose text is a prefix of the new text (e.g. bold "NOTE:" or a heading)
    keep=0; acc=''
    for r in trs:
        t=html.unescape(''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>',r.group(0))))
        if t and new.startswith(acc+t) and len(acc+t)<len(new) and keep<len(trs)-1: acc+=t; keep+=1
        else: break
    rest=new[len(acc):]
    tgt=trs[keep]; rpr=re.search(r'<w:rPr>.*?</w:rPr>',tgt.group(0),re.S)
    newrun='<w:r>'+(rpr.group(0) if rpr else '')+'<w:t xml:space="preserve">'+esc(rest)+'</w:t></w:r>'
    out=p
    for r in reversed(trs[keep:]):
        out=out[:r.start()]+(newrun if r is tgt else '')+out[r.end():]
    return out
NEW={
 'Project Type:': 'Project Type: General Cleaning Services',
 'Cleaning Protocol: ': None,
 'It is in the client’s best interest': "This estimate covers general cleaning, specialty cleaning and odor removal for the areas and items listed. The work is set forth according to a visual inspection of the affected areas. Customer understands that this is strictly a cleaning contract; it does not include testing or the removal of building materials unless they are listed in this estimate. There may be areas that have elevated or unusual levels of odors; we will only clean the affected areas listed in this estimate.",
 'Negative Air Machines': "Air scrubbers and deodorization equipment may be set up to help remove airborne particles and odors. If containment is utilized it must not be broken without authorization from SERVPRO at any time. Deodorization, such as fogging or hydroxyl treatment, may be performed in the affected area(s). After cleaning is complete, the equipment may need to run for a few days. Client is responsible for all equipment while it is in the client’s care and/or custody, including but not limited to, loss, theft, vandalism, disappearance or any damage caused by any means. The equipment will be connected to the electrical system in the client’s dwelling/structure.  Client warrants the integrity and safety of said electrical system.  The client agrees to hold SERVPRO and respective representatives harmless and indemnify it from any and all claims, including costs, expenses and attorney’s fees, resulting from the use of the equipment or any defects in the electrical or plumbing system in the client’s dwelling/structure.  The client is responsible for any increased utility costs during the project. Customer also understands that any containment or protection utilized is taped to building materials that may be damaged as a result of its usage and will not hold SERVPRO responsible for any repairs.",
 '-SERVPRO does not guarantee': "-SERVPRO does not guarantee that the premises will pass any kind of air quality test, as this estimate is limited to cleaning the areas and items listed. Surfaces and contents not listed in this estimate are not included.",
 'All contaminated debris': "All debris from the cleaning will be removed from the job site.",
 'If any reconstruction is necessary after remediation': "If any reconstruction is necessary after the cleaning, SERVPRO will be happy to supply an additional estimate. No replacement materials are included in this estimate!",
 'Due to the unpredictable nature of odors': "Due to the unpredictable nature of odors in a building or the cause of the odor, customer understands that it may not be possible to eliminate all odors in the building. We are providing a best effort to eliminate any odors by implementing the scope outlined; however, the results cannot be guaranteed. Please be prepared to keep occupants out of the work area while cleaning and deodorization are taking place.",
 'Client acknowledges that attic spaces': "Client acknowledges that attic spaces, pull-down stairs, and access systems, particularly in structures utilizing truss or lightweight framing, are not designed to support regular or repeated foot traffic or the weight of personnel and equipment. While performing cleaning or related services, our technicians may need to access and traverse these areas using existing attic entry points, including pull-down stairs.",
 'NOTE:    If additional dumpster space': "NOTE:    If additional dumpster space is necessary during the course of the project, supplementary costs may occur.  These costs would be estimated and communicated to the appropriate person prior to continuation.",
 'NOTE:    If there are unit components': "NOTE:    If there are HVAC components or vents located in the affected area, dust, debris and odors may have traveled through the HVAC system. We suggest that an air duct cleaning be performed with this cleaning, as recommended by the National Air Duct Cleaning Association (NADCA). We may have included this cost in the estimate. Please note that the HVAC system should remain off, or the supply and return registers in the work area should be sealed, while the cleaning is being performed.",
 'NOTE:    All remaining salvageable': "NOTE:    All remaining salvageable items will be cleaned as needed, moved to a predetermined location and covered for protection during the cleaning. All unsalvageable soiled or damaged items will be removed and discarded with the client’s approval.",
 'NOTE:   This estimate does not include any linens': "NOTE:   This estimate does not include any linens/clothing laundering.  If it is recommended that any clothing get laundered as part of this cleaning, it will be the client's responsibility to have these items cleaned in accordance with the manufacturer's labels.  They should not be returned to the cleaned areas until the cleaning is complete.",
 'NOTE:    All sources and affected areas': "NOTE:    All sources of odor and affected areas should be identified before work begins. If there are any additional areas of concern besides the job area(s) listed in this estimate, please point them out before the cleaning is started.",
}
paras=list(re.finditer(r'<w:p[ >](?:(?!</w:p>).)*?</w:p>',doc,re.S))
done=set(); out=doc
for m in reversed(paras):
    p=m.group(0); t=ptext(p).strip()
    tn=re.sub(r'\s+',' ',t.replace('\xa0',' '))
    for key,new in NEW.items():
        kn=re.sub(r'\s+',' ',key.replace('\xa0',' ')).strip()
        if new and tn.startswith(kn):
            if key.startswith('NOTE:'):
                pre=re.match(r'NOTE:[\s\xa0]*',t).group(0); new=pre+re.sub(r'^NOTE:\s*','',new)
            if key=='Project Type:' and not t.startswith('Project Type:'): continue
            out=out[:m.start()]+set_text(p,new)+out[m.end():]; done.add(key); break
# the payment paragraph: drop the clearance/airborne test sentence
a="Business does not guarantee that the cleaned areas will pass a clearance test of any kind and will not perform any additional cleaning necessary to pass. any kind of airborne or sample test. "
pm=[m for m in re.finditer(r'<w:p[ >](?:(?!</w:p>).)*?</w:p>',out,re.S) if 'Business does not guarantee' in ptext(m.group(0))]
assert len(pm)==1
p=pm[0].group(0)
p2=re.sub(r'Business does not guarantee[^<]*?sample test\.\s*','',p)
assert p2!=p
out=out.replace(p,p2); done.add('payment')
missing=[k for k,v in NEW.items() if v and k not in done]
print('rewritten',len(done),'missing',missing)
T=ptext(out); left=[(w,T[max(0,T.lower().find(w.lower())-60):T.lower().find(w.lower())+40]) for w in ['mold','remediation','microbial','IEP','Indoor Environmental','clearance','antimicrobial','airborne','spores'] if w.lower() in T.lower()]
print('words left:', left)
zo=zipfile.ZipFile(OUT,'w',zipfile.ZIP_DEFLATED)
for i in z.infolist():
    data=out.encode() if i.filename=='word/document.xml' else z.read(i.filename)
    zo.writestr(i,data)
zo.close()

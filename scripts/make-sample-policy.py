"""Fictional specimen policy -> clean PDF + phone-style photos (tilt, blur, shadow)."""
import subprocess, numpy as np
from PIL import Image, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, PageBreak, Spacer
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
s=getSampleStyleSheet(); P=lambda t,k='BodyText':Paragraph(t,s[k])
rows=[["Policy Number","SPECIMEN-000123"],["Plan Name","Suraksha Dhan Endowment Plan (Non-Linked, Participating)"],
["Policy Term","20 years"],["Premium Paying Term","10 years"],["Mode of Premium Payment","Yearly"],
["Instalment Premium (excl. taxes)","Rs. 50,000"],["Basic Sum Assured","Rs. 5,00,000"],
["Date of Commencement","01/12/2026"],["Date of Maturity","01/12/2046"]]
t=Table([[P(a),P(b)] for a,b in rows],colWidths=[190,290]); t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),.5,colors.grey)]))
cl=["<b>4. Premium.</b> The Policyholder shall pay the Instalment Premium on each due date throughout the Premium Paying Term.",
"<b>7. Surrender.</b> The Policy shall acquire a Surrender Value only after premiums for at least one full Policy Year have been paid. The amount payable on surrender may be substantially lower than the total premiums paid.",
"<b>8. Bonuses.</b> This is a participating policy. Future bonuses are not guaranteed and depend on the experience of the Company.",
"<b>11. Free Look Period.</b> If the Policyholder disagrees with any term, the Policy may be returned within 30 days from the date of receipt of the Policy Document.",
"<b>12. Nature of Contract.</b> This is a contract of life insurance. It is not a bank deposit."]
SimpleDocTemplate("policy.pdf",pagesize=A4).build([P("SPECIMEN - Fictional Life Insurance Co.","Title"),P("Policy Schedule","Heading2"),t,PageBreak(),P("Policy Conditions","Heading2")]+[x for c in cl for x in (P(c),Spacer(1,10))])
subprocess.run("pdftoppm -r 150 -png policy.pdf page",shell=True,check=True)
rng=np.random.default_rng(1)
for n in (1,2):
    im=Image.open(f"page-{n}.png").convert("RGB")
    for name,rot,blur,dark in (("ok",2,.6,.2),("bad",6,1.6,.5)):
        j=im.rotate(rot,expand=True,fillcolor=(95,75,60),resample=Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
        a=np.asarray(j,dtype=np.float32); a=a*(1-dark*np.linspace(0,1,a.shape[1])[None,:,None])+rng.normal(0,6,a.shape)
        Image.fromarray(a.clip(0,255).astype(np.uint8)).save(f"photo_{name}_{n}.jpg",quality=70)

import sys, os
from PIL import Image
def sheet(files, out, cols, w):
    ims=[Image.open(f).convert('RGB') for f in files]
    h=round(ims[0].height*w/ims[0].width)
    rows=(len(ims)+cols-1)//cols
    S=Image.new('RGB',(cols*(w+8)+8, rows*(h+8)+8),(40,40,40))
    for i,im in enumerate(ims):
        im=im.resize((w,h), Image.LANCZOS); S.paste(im,(8+(i%cols)*(w+8), 8+(i//cols)*(h+8)))
    S.save(out, quality=86)
args=sys.argv[1:]; out=args[0]; cols=int(args[1]); w=int(args[2]); files=args[3:]
sheet(files,out,cols,w)

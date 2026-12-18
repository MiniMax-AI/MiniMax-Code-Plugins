import sys, os
import pypdfium2 as pdfium

src = sys.argv[1]
outdir = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(src)
scale = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
os.makedirs(outdir, exist_ok=True)
pdf = pdfium.PdfDocument(src)
base = os.path.splitext(os.path.basename(src))[0]
for i in range(len(pdf)):
    page = pdf[i]
    bitmap = page.render(scale=scale)
    img = bitmap.to_pil()
    out = os.path.join(outdir, f"{base}_p{i+1}.png")
    img.save(out)
    print(out, img.size)
print("pages:", len(pdf))

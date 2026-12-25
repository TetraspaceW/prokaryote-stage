# usage: python extract_kadoya2020.py Kadoya2020.pdf > kadoya2020_fig3b.csv   (PDF: https://faculty.washington.edu/dcatling/Kadoya2020_Cold_Moderate_pCO2_Hadean.pdf)
# Extract Kadoya et al. (2020) Fig. 3b (surface temperature: median and 95% interval of their standard case, with impact-ejecta weathering)
# from the PDF's vector paths, by intersecting vertical lines with each path's edges.
import sys, numpy as np, pymupdf
page = pymupdf.open(sys.argv[1])[6]; dr = page.get_drawings()
def edges(i):
    E = []
    for it in dr[i]["items"]:
        if it[0] == "l": E.append(((it[1].x, it[1].y), (it[2].x, it[2].y)))
        elif it[0] == "c":
            p0, c1, c2, p3 = it[1:5]; ts = np.linspace(0, 1, 9)
            B = [((1-t)**3*p0.x+3*(1-t)**2*t*c1.x+3*(1-t)*t*t*c2.x+t**3*p3.x, (1-t)**3*p0.y+3*(1-t)**2*t*c1.y+3*(1-t)*t*t*c2.y+t**3*p3.y) for t in ts]
            E += list(zip(B[:-1], B[1:]))
    return E
# axis calibration from the tick marks: x: 3.5 Ga at 218.75 pt, 4.5 Ga at 357.8 pt; y: 300 K at 288.35 pt, 250 K at 324.0 pt
xof = lambda g: 218.75 + (g - 3.5) * (357.8 - 218.75)
kel = lambda y: 300 - (y - 288.35) * 50 / (324.0 - 288.35)
def cuts(E, x):
    return np.array([a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) for a, b in E if (a[0] - x) * (b[0] - x) <= 0 and a[0] != b[0]])
B, M = edges(61), edges(62)  # the grey 95% band and the solid median line
print("age_Ga,T_K_lo95,T_K_median,T_K_hi95")
for g in np.round(np.arange(3.5, 4.401, 0.05), 2):
    x = min(max(xof(g), 219.0), 343.7); b, m = cuts(B, x), cuts(M, x)
    print(f"{g:.2f},{kel(b.max()):.1f},{kel(m.mean()):.1f},{kel(b.min()):.1f}")

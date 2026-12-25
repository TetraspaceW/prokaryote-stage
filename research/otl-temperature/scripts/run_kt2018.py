"""Run Krissansen-Totton, Arney & Catling (2018) geological carbon cycle model (their published code,
ported to Python 3) as a Monte Carlo ensemble, sampling the same parameter ranges as their
main_code_parallel.py, and write percentiles of surface temperature and pCO2 through time.

usage: KT_METHANE=0|1 python run_kt2018.py MODEL_DIR N_ITER OUT.csv   (MODEL_DIR from get_kt2018.sh)
"""
import sys, os, numpy as np, warnings
from concurrent.futures import ProcessPoolExecutor
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.abspath(sys.argv[1]))
from model_functions_reformate import Forward_Model


def one(seed):
    rng = np.random.default_rng(seed)
    u = rng.uniform
    for attempt in range(20):
        p = dict(
            F_outgass=u(6e12, 10e12), n=u(1.0, 2.5), alt_frac=u(0.5, 1.5), tdep_weath=u(10., 40.),
            climp=u(0.1, 0.5), W=u(2e4, 1e6), Mp_frac=0.01, lfrac=u(0.1, 0.75), growth_timing=u(2.0, 3.0),
            new_add_Ca=0.0, mod_sea=.45e12, carb_exp=u(0.1, 0.5), sed_thick=u(0.2, 1.0), fpel=0.0,
            F_carbw=u(7e12, 14e12), CWF=u(0.1, 0.999), deep_grad=u(0.8, 1.4), coef_for_diss=u(0.0, 0.5),
            beta=u(0.0, 2.0), mm=u(1.0, 2.0), n_out=u(0.0, 0.73), Ebas=u(60000., 100000.))
        try:
            out, imb = Forward_Model(p['W'], p['F_outgass'], p['n'], p['climp'], p['tdep_weath'], p['mod_sea'],
                                     p['alt_frac'], p['Mp_frac'], p['lfrac'], p['carb_exp'], p['sed_thick'],
                                     p['F_carbw'], p['fpel'], p['CWF'], p['deep_grad'], p['coef_for_diss'],
                                     p['beta'], p['n_out'], p['mm'], p['growth_timing'], p['new_add_Ca'], p['Ebas'])
        except Exception:
            continue
        out = [np.real(np.asarray(a, dtype=complex)) for a in out]
        # same acceptance tests as the original: physical pore-space pH/bicarbonate, mass conserved
        if np.isnan(out[7][98]) or out[14][98] < 0.0 or abs(imb) > 0.2:
            continue
        return out[4], out[17], out[6]
    return None


if __name__ == "__main__":
    n_iter, out = int(sys.argv[2]), sys.argv[3]
    base = 20181000 + 100000 * int(os.environ.get("KT_METHANE", "0"))
    with ProcessPoolExecutor(4) as ex:
        res = [r for r in ex.map(one, range(base, base + n_iter), chunksize=8) if r is not None]
    t = res[0][0] / 1e9
    T = np.array([r[1] for r in res])
    C = np.array([r[2] for r in res])
    q = [2.5, 16, 50, 84, 97.5]
    Tq = np.percentile(T, q, axis=0)
    Cq = np.percentile(C, q, axis=0)
    with open(out, "w") as f:
        f.write("age_Ga,T_K_p2.5,T_K_p16,T_K_p50,T_K_p84,T_K_p97.5,pCO2_bar_p2.5,pCO2_bar_p16,pCO2_bar_p50,pCO2_bar_p84,pCO2_bar_p97.5\n")
        for i in range(len(t)):
            f.write(",".join([f"{t[i]:.4f}"] + [f"{v:.2f}" for v in Tq[:, i]] + [f"{v:.4g}" for v in Cq[:, i]]) + "\n")
    # every accepted trajectory too (temperature in 0.1 K steps), for the synthesis in synthesize.py
    np.savez_compressed(out[:-4] + "_trajectories.npz", t=t, T_dK=np.round(T * 10).astype(np.int16))
    print(f"{len(res)} accepted of {n_iter}")
    for age in (4.0, 3.5, 3.0, 2.5, 2.0, 1.5, 0.0):
        i = int(np.argmin(abs(t - age)))
        print(f"{t[i]:.2f} Ga  T(°C) 2.5/50/97.5 = {Tq[0,i]-273.15:.1f} / {Tq[2,i]-273.15:.1f} / {Tq[4,i]-273.15:.1f}   pCO2 median {Cq[2,i]:.3g} bar")

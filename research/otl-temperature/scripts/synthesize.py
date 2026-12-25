#!/usr/bin/env python3
"""All-evidence synthesis of Earth's global mean surface temperature, 4.4 to 1.5 Ga.

Method (the reasons for each number are in synthesis.json):
  1. Prior: whole temperature histories from the Krissansen-Totton et al. (2018) carbon-cycle model
     (CO2-only and methane runs), extended back from 4.0 Ga either along Kadoya et al. (2020)'s
     impact-weathering ensemble or as a drifting no-impact continuation, each history given a smooth
     random structural error.
  2. Likelihood: each line of evidence (isotope proxies, resurrected proteins, an independent climate
     model, glaciations, the open-water rock record, Hadean zircons, evaporite gypsum) scores every
     history. Proxies are robust: each group is a thermometer with probability p, else uninformative.
  3. Posterior: histories are importance-weighted by the product of the scores; weighted percentiles
     at each age give the curve. Leave-one-out reweighting shows what each line of evidence did.

usage: python scripts/synthesize.py      (needs numpy and scipy; reads and writes files beside it)
writes synthesis.csv (percentiles), synthesis_bands.csv (the chart's narrowest ranges and band medians),
synthesis_variants.csv and synthesis_summary.json
"""
import json, os
import numpy as np
from scipy.special import ndtr, ndtri

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY_AGES = [4.3, 4.0, 3.8, 3.5, 3.4, 3.2, 2.9, 2.7, 2.5, 2.3, 2.0, 1.75, 1.5]
QUANTS = [0.05, 0.17, 0.25, 0.5, 0.75, 0.83, 0.95]


def npdf(x, mu, s):
    return np.exp(-0.5 * ((x - mu) / s) ** 2) / (s * np.sqrt(2 * np.pi))


class Synthesis:
    def __init__(self):
        self.cfg = json.load(open(os.path.join(HERE, "synthesis.json")))
        est = json.load(open(os.path.join(HERE, "estimates.json")))
        self.est = {e["id"]: e for e in est["estimates"]}
        self.glac = {g["id"]: g for g in est["glaciations"]}
        g = self.cfg["grid"]
        self.ages = np.round(np.arange(g["from"], g["to"] + 1e-9, g["step"]), 4)
        self.rng = np.random.default_rng(self.cfg["seed"])
        self._prior()

    # ---------- prior histories ----------
    def _prior(self):
        P, ages, rng = self.cfg["prior"], self.ages, self.rng
        traj = np.load(os.path.join(HERE, "kt2018_trajectories.npz"))
        t = traj["t"]
        bases, scen, rank = [], [], []
        j35 = int(np.argmin(abs(ages - 3.5)))
        for s in P["scenarios"]:
            T = traj[s["key"]].astype(float) / 10 - 273.15
            Ti = np.array([np.interp(np.minimum(ages, 4.0), t, row) for row in T])  # held at 4.0 Ga value beyond
            r = (np.argsort(np.argsort(Ti[:, j35])) + 0.5) / len(Ti)
            bases.append(Ti); scen += [s["id"]] * len(Ti); rank.append(r)
        K = P["drawsPerTrajectory"]
        base = np.repeat(np.vstack(bases), K, axis=0)
        self.scen = np.repeat(np.array(scen), K)
        rank = np.repeat(np.concatenate(rank), K)
        N, nA = base.shape

        # Hadean: half the histories follow Kadoya et al. 2020 (rank-matched), half drift from the 4.0 Ga value
        H = P["hadean"]
        self.p_impact0 = H["pImpactWeathering"] if 0 < H["pImpactWeathering"] < 1 else 0.5
        self.impact = rng.random(N) < self.p_impact0
        kad = np.genfromtxt(os.path.join(HERE, "kadoya2020_fig3b.csv"), delimiter=",", names=True)
        keep = kad["age_Ga"] <= 4.35 + 1e-9  # the 4.40 Ga row is the model's start-up transient
        ka = kad["age_Ga"][keep]
        lo, med, hi = (np.interp(ages, ka, kad[c][keep]) - 273.15 for c in ("T_K_lo95", "T_K_median", "T_K_hi95"))
        rho = H["rankCorrelation"]
        z = rho * ndtri(rank) + np.sqrt(1 - rho ** 2) * rng.standard_normal(N)
        zz = z[:, None] / 1.959964
        kq = med + np.where(zz < 0, zz * (med - lo), zz * (hi - med))
        beta = np.clip((ages - H["blendFrom"]) / (4.0 - H["blendFrom"]), 0, 1)
        T_imp = (1 - beta) * base + beta * kq
        drift = H["noImpactDriftSd"] * np.clip((ages - 4.0) / 0.4, 0, None)
        T_no = base + drift[None, :] * rng.standard_normal(N)[:, None]
        T = np.where(self.impact[:, None], T_imp, T_no)

        # structural error: smooth Gaussian-process offset, heavy-tailed amplitude, growing with age
        S = P["structural"]
        d = ages[:, None] - ages[None, :]
        w, V = np.linalg.eigh(np.exp(-0.5 * (d / S["lengthGa"]) ** 2))
        g = rng.standard_normal((N, nA)) @ (V * np.sqrt(np.clip(w, 0, None))).T
        amp = np.where(rng.random(N) < S["pLarge"], S["sdLarge"], S["sdSmall"])
        growth = 1 + S["growthTo4Ga"] * np.clip((ages - 1.5) / 2.5, 0, None)
        # and the wobble a long-term model smooths away: rough (Ornstein-Uhlenbeck) components, bigger or smaller by era,
        # with cold swings stretched and warm ones shrunk
        Wb = S["wobble"]
        dm = np.abs(d) * 1000
        wob = np.zeros((N, nA))
        for c in Wb["components"]:
            ev, V = np.linalg.eigh(np.exp(-dm / c["lengthMyr"]))
            wob += c["sd"] * (rng.standard_normal((N, nA)) @ (V * np.sqrt(np.clip(ev, 0, None))).T)
        env = np.ones(nA)
        for e in Wb["eras"]:
            b = Wb["eraBlendMyr"] / 1000
            inside = np.clip((ages - e["to"] + b / 2) / b, 0, 1) * np.clip((e["from"] - ages + b / 2) / b, 0, 1)
            env *= 1 + (e["scale"] - 1) * inside
        wob *= env[None, :]
        wob = np.where(wob < 0, Wb["coldScale"] * wob, Wb["warmScale"] * wob)
        self.T = T + amp[:, None] * growth[None, :] * g + wob
        self.N = N

    def prior_logw(self, p_impact=None, methane_weight=None):
        P = self.cfg["prior"]
        pI = P["hadean"]["pImpactWeathering"] if p_impact is None else p_impact
        sw = {s["id"]: s["weight"] for s in P["scenarios"]}
        if methane_weight is not None:
            sw = {"nominal": 1 - methane_weight, "methane": methane_weight}
        lw = np.zeros(self.N)
        for sid, wt in sw.items():
            m = self.scen == sid
            lw[m] = np.log(wt / m.sum()) if wt > 0 else -np.inf
        with np.errstate(divide="ignore"):
            lw += np.where(self.impact, np.log(pI / self.p_impact0), np.log((1 - pI) / (1 - self.p_impact0)))
        return lw

    # ---------- evidence ----------
    def cols(self, lo, hi):
        """Temperatures over an age window (N x m); a point age is interpolated."""
        a = self.ages
        if hi - lo < 1e-9:
            i = int(np.clip(np.searchsorted(a, lo) - 1, 0, len(a) - 2))
            f = (lo - a[i]) / (a[i + 1] - a[i])
            return ((1 - f) * self.T[:, i] + f * self.T[:, i + 1])[:, None]
        m = (a >= lo - 1e-9) & (a <= hi + 1e-9)
        return self.T[:, m]

    def coldest(self, Tw, myr):  # kept for the floors
        """Coldest mean over any myr-Myr stretch within a window (N x m), reading the history as a line between grid
        points (trapezoid weights: k points spanning exactly myr Myr, ends counted half), or the window mean if shorter."""
        k = int(round(myr / 1000 / (self.ages[1] - self.ages[0]))) + 1
        if k <= 1: return Tw.min(axis=1)
        if k >= Tw.shape[1]: return Tw.mean(axis=1)
        wt = np.ones(k); wt[[0, -1]] = 0.5; wt /= wt.sum()
        win = np.lib.stride_tricks.sliding_window_view(Tw, k, axis=1)  # N x (m-k+1) x k
        return (win @ wt).min(axis=1)

    def running(self, Tw, myr):
        """Means over every myr-Myr stretch within a window (trapezoid weights, exact length): N x (m-k+1)."""
        k = int(round(myr / 1000 / (self.ages[1] - self.ages[0]))) + 1
        if k <= 1: return Tw
        if k >= Tw.shape[1]: return Tw.mean(axis=1, keepdims=True)
        wt = np.ones(k); wt[[0, -1]] = 0.5; wt /= wt.sum()
        return np.lib.stride_tricks.sliding_window_view(Tw, k, axis=1) @ wt

    def ceiling_p(self, R, lat):
        """Chance each stretch mean in R was cold enough for ice at the given latitude mix ({class: probability})."""
        C = self.cfg["glaciations"]["ceilings"]
        return sum(pr * ndtr((C[k]["value"] - R) / C[k]["softness"]) for k, pr in lat.items())

    @staticmethod
    def in_order(ps, step):
        """Best product over stretches t1 < t2 < ... (each at least step apart) of ps[0][t1] * ps[1][t2] * ..."""
        f = np.maximum.accumulate(ps[0], axis=1)
        for p in ps[1:]:
            nxt = np.zeros_like(p)
            nxt[:, step:] = f[:, :-step] * p[:, step:]
            f = np.maximum.accumulate(nxt, axis=1)
        return f[:, -1]

    def glac_parts(self, gid):
        """The chance the history was glacial when and where the deposits say, and for the Huronian the two
        Makganyene cases (same event as the Ramsay Lake, or a separate glaciation) separately."""
        G, g = self.cfg["glaciations"], self.glac[gid]
        myr = G["durationMyr"][gid]
        R = self.running(self.cols(g["lo"], g["hi"]), myr)
        ep = G.get("episodes", {}).get(gid)
        if not ep: return {"all": self.ceiling_p(R, G["latitude"][gid]).max(axis=1)}
        step = int(round((myr + ep["minGapMyr"]) / 1000 / (self.ages[1] - self.ages[0])))
        fm = [self.ceiling_p(R, f["latitude"]) for f in ep["formations"]]
        mk = ep["makganyene"]
        pm = self.ceiling_p(R, mk["latitude"])
        same = list(fm); same[mk["sameAs"]] = pm  # one glaciation, reaching the tropics
        sep = mk["ifSeparate"]["first"] * self.in_order([pm] + fm, step) + mk["ifSeparate"]["last"] * self.in_order(fm + [pm], step)
        return {"same": self.in_order(same, step), "separate": sep}

    def glac_p(self, gid):
        parts = self.glac_parts(gid)
        if "all" in parts: return parts["all"]
        m = self.cfg["glaciations"]["episodes"][gid]["makganyene"]["pSeparate"]
        return (1 - m) * parts["same"] + m * parts["separate"]

    def p_extra_glaciation(self, w, gid):
        """Posterior chance that the Makganyene was a separate glaciation, given that the deposits are glacial."""
        parts = self.glac_parts(gid)
        m = self.cfg["glaciations"]["episodes"][gid]["makganyene"]["pSeparate"]
        return float(w @ (m * parts["separate"] / np.maximum((1 - m) * parts["same"] + m * parts["separate"], 1e-300)))

    def glac_fail(self, w, gid):
        """Posterior chance the history was too warm for the ice the deposits record."""
        return round(float(w @ (1 - self.glac_p(gid))), 3)

    def proxy_group(self, grp, p=None):
        pc = self.cfg["proxies"]
        p = grp["p"] if p is None else p
        mu, sd = grp["offset"], grp["offsetSd"]
        z = ndtri(0.5 + pc["rangeAs"] / 2)
        u = 1.0 / pc["uninformativeSpan"]
        logf = np.zeros(self.N)
        for mid in grp["members"]:
            e = self.est[mid]
            Tw = self.cols(e["ageLo"], e["ageHi"])
            if e.get("bound") == "upper":
                W = pc["upperBoundSlack"]
                f = (ndtr((e["hi"] - Tw - mu) / sd) - ndtr((e["hi"] - W - Tw - mu) / sd)) / W
            else:
                c = (e["lo"] + e["hi"]) / 2
                sr = grp.get("approxSd", 3) if e.get("approx") else max((e["hi"] - e["lo"]) / (2 * z), 1.0)
                f = npdf(c, Tw + mu, np.hypot(sr, sd))
            logf += np.log(f.mean(axis=1) + 1e-300)
        n = len(grp["members"])
        return np.logaddexp(np.log(p) + logf, np.log1p(-p) + n * np.log(u)) if p < 1 else logf

    def terms(self, proxy_p=None, glacial_q=None):
        """Log-likelihood of every history under each line of evidence: {id: (label, age, array)}."""
        out = {}
        for grp in self.cfg["proxies"]["groups"]:
            kinds = {self.est[m]["kind"] for m in grp["members"]}
            pp = proxy_p if (proxy_p is not None and kinds == {"isotope"}) else None
            age = float(np.mean([self.est[m]["age"] for m in grp["members"]]))
            out[grp["id"]] = (grp["label"], age, self.proxy_group(grp, pp))
        G = self.cfg["glaciations"]
        for gid, c in G["confidence"].items():
            g = self.glac[gid]
            q = (glacial_q or {}).get(gid, c["q"])
            L = (1 - q) + q * self.glac_p(gid)
            with np.errstate(divide="ignore"):
                L = np.maximum(L, 1e-300)
            out["glacial-" + gid] = (g["name"], (g["lo"] + g["hi"]) / 2, np.log(L))
        for f in self.cfg["floors"]:
            Tw = self.cols(f["lo"], f["hi"])
            if "except" in f:  # the stretches either side of the excluded interval, kept apart
                a = self.ages[(self.ages >= f["lo"] - 1e-9) & (self.ages <= f["hi"] + 1e-9)]
                segs = [Tw[:, a < f["except"][0] - 1e-9], Tw[:, a > f["except"][1] + 1e-9]]
            else:
                segs = [Tw]
            segs = [x for x in segs if x.shape[1]]
            if f["stat"] == "min":
                stat = np.min([self.coldest(x, f.get("runningMyr", 0)) for x in segs], axis=0)
            else:
                stat = np.hstack(segs).mean(axis=1)
            L = (1 - f["q"]) + f["q"] * ndtr((stat - f["floor"]) / f["softness"])
            out[f["id"]] = (f["label"], (f["lo"] + f["hi"]) / 2, np.log(L))
        gy = self.cfg["gypsum"]
        Tw = self.cols(gy["lo"], gy["hi"])
        s = np.hypot(3.0, gy["offsetSd"])
        fa = gy["pHaliteSaturated"] * ndtr((18 - Tw - gy["offset"]) / s) + \
            (1 - gy["pHaliteSaturated"]) * ndtr((58 - Tw - gy["offset"]) / s)
        out["gypsum"] = (gy["label"], (gy["lo"] + gy["hi"]) / 2, np.log((1 - gy["q"]) + gy["q"] * fa.mean(axis=1)))
        return out

    # ---------- summaries ----------
    @staticmethod
    def normalise(lw):
        w = np.exp(lw - lw[np.isfinite(lw)].max())
        w[~np.isfinite(lw)] = 0
        return w / w.sum()

    def quantiles(self, w, qs=QUANTS, idx=None):
        cols = range(len(self.ages)) if idx is None else idx
        out = np.empty((len(qs), len(cols)))
        for k, j in enumerate(cols):
            o = np.argsort(self.T[:, j])
            cw = np.cumsum(w[o])
            out[:, k] = self.T[o, j][np.minimum(np.searchsorted(cw, qs), len(o) - 1)]
        return out

    def bands(self, w, j, levels=(0.5, 0.9), step=0.1):
        """Narrowest ranges (highest-density regions) holding each level of probability at age index j,
        from a weighted kernel density, as lists of (lo, hi) pieces; and the median of the probability
        inside each piece of the narrowest 50% range, so there is one middle line per band."""
        T = self.T[:, j]
        edges = np.arange(np.floor(T.min()) - 10, np.ceil(T.max()) + 10 + step, step)
        h = np.histogram(T, edges, weights=w)[0]
        o = np.argsort(T); cw = np.cumsum(w[o])
        q25, q75 = T[o][np.searchsorted(cw, [0.25, 0.75])]
        sd = np.sqrt(w @ (T - w @ T) ** 2)
        bw = max(0.75, 0.9 * min(sd, (q75 - q25) / 1.34) * (1 / np.sum(w ** 2)) ** -0.2)
        x = np.arange(-4 * bw, 4 * bw + step, step)
        dens = np.convolve(h, np.exp(-0.5 * (x / bw) ** 2), "same")
        dens /= dens.sum()
        out = {}
        for lev in levels:
            srt = np.sort(dens)[::-1]
            thr = srt[min(np.searchsorted(np.cumsum(srt), lev), len(srt) - 1)]
            m = dens >= thr
            idx = np.flatnonzero(np.diff(np.concatenate([[0], m.astype(int), [0]])))
            runs = [[a, b] for a, b in zip(idx[::2], idx[1::2]) if dens[a:b].sum() >= 0.01]  # drop specks
            merged = [runs[0]]
            for r in runs[1:]:
                if (r[0] - merged[-1][1]) * step < 1.0: merged[-1][1] = r[1]  # close hairline gaps
                else: merged.append(r)
            out[lev] = [(float(edges[a]), float(edges[b])) for a, b in merged]
        meds = []
        for lo, hi in out[levels[0]]:
            sel = (T >= lo) & (T < hi)
            tt, ww = T[sel], w[sel]; oo = np.argsort(tt)
            meds.append(float(tt[oo][np.searchsorted(np.cumsum(ww[oo]) / ww.sum(), 0.5)]))
        return out, meds

    def at(self, w):
        out = {}
        for a in KEY_AGES:
            b, meds = self.bands(w, int(np.argmin(abs(self.ages - a))))
            out[f"{a:g}"] = {"lo": round(b[0.9][0][0], 1), "hi": round(b[0.9][-1][1], 1), "med": [round(m, 1) for m in meds]}
        return out


def main():
    S = Synthesis()
    lp = S.prior_logw()
    terms = S.terms()
    ll = sum(t[2] for t in terms.values())
    w = S.normalise(lp + ll)
    wp = S.normalise(lp)
    ess = 1 / np.sum(w ** 2)

    q = S.quantiles(w)
    qp = S.quantiles(wp, (0.05, 0.5, 0.95))
    mean = (w[:, None] * S.T).sum(axis=0)
    pb0 = (w[:, None] * (S.T < 0)).sum(axis=0)
    pa40 = (w[:, None] * (S.T > 40)).sum(axis=0)
    with open(os.path.join(HERE, "synthesis.csv"), "w") as f:
        f.write("age_Ga,p05,p17,p25,p50,p75,p83,p95,mean,prior_p05,prior_p50,prior_p95,P_below_0C,P_above_40C\n")
        for j, a in enumerate(S.ages):
            f.write(",".join([f"{a:.3f}"] + [f"{v:.1f}" for v in q[:, j]] + [f"{mean[j]:.1f}"] +
                             [f"{v:.1f}" for v in qp[:, j]] + [f"{pb0[j]:.3f}", f"{pa40[j]:.3f}"]) + "\n")

    # the chart's bands: narrowest 50% and 90% ranges, and the median inside each 50% band
    # Each age is estimated separately from the same weighted histories, and the wobbles make neighbouring ages
    # share less, so the edges carry sampling noise over 10-30 Myr. A Gaussian smoothing (sigma 10 Myr) removes it,
    # within each stretch where the number of bands stays the same; real features here (glacial windows of 40 Myr
    # and more) are wider than that.
    B = [S.bands(w, j) for j in range(len(S.ages))]
    shape = [(len(B[k][0][0.5]), len(B[k][0][0.9])) for k in range(len(B))]
    sig = 0.010 / S.cfg["grid"]["step"]
    def smooth(get, k):
        lo = hi = k
        while lo > 0 and shape[lo - 1] == shape[k] and k - lo < 3 * sig: lo -= 1
        while hi < len(B) - 1 and shape[hi + 1] == shape[k] and hi - k < 3 * sig: hi += 1
        ks = np.arange(lo, hi + 1); wt = np.exp(-0.5 * ((ks - k) / sig) ** 2)
        return sum(wi * get(i) for wi, i in zip(wt, ks)) / wt.sum()
    fmtp = lambda ps: "|".join(f"{lo:.1f}..{hi:.1f}" for lo, hi in ps)
    with open(os.path.join(HERE, "synthesis_bands.csv"), "w") as f:
        f.write("age_Ga,band50,band90,median\n")
        for k, a in enumerate(S.ages):
            b = {lev: [tuple(smooth(lambda i: np.array(B[i][0][lev][n]), k)) for n in range(len(B[k][0][lev]))] for lev in (0.5, 0.9)}
            meds = [float(smooth(lambda i: B[i][1][n], k)) for n in range(len(B[k][1]))]
            f.write(f"{a:.3f},{fmtp(b[0.5])},{fmtp(b[0.9])},{'|'.join(f'{m:.1f}' for m in meds)}\n")

    # what each line of evidence did: median with everything, minus median with that line left out
    idx = [int(np.argmin(abs(S.ages - a))) for a in KEY_AGES]
    med_all = S.quantiles(w, (0.5,), idx)[0]
    influence = []
    for tid, (label, age, arr) in terms.items():
        w_wo = S.normalise(lp + ll - arr)
        med_wo = S.quantiles(w_wo, (0.5,), idx)[0]
        shift = med_all - med_wo
        k = int(np.argmax(abs(shift)))
        j = int(np.argmin(abs(S.ages - age)))
        own = float(S.quantiles(w, (0.5,), [j])[0][0] - S.quantiles(w_wo, (0.5,), [j])[0][0])
        influence.append({"id": tid, "label": label, "age": round(age, 2), "shiftAtOwnAge": round(own, 1),
                          "largestShift": round(float(shift[k]), 1), "largestShiftAge": KEY_AGES[k]})

    variants, vq = [], []
    for v in S.cfg["variants"]:
        st = v["set"]
        lpv = S.prior_logw(st.get("pImpactWeathering"), st.get("methaneWeight"))
        llv = sum(t[2] for t in S.terms(st.get("proxyP"), st.get("glacialQ")).values()) if ("proxyP" in st or "glacialQ" in st) else ll
        wv = S.normalise(lpv + llv)
        variants.append({"id": v["id"], "label": v["label"], "ess": round(float(1 / np.sum(wv ** 2))),
                         "keyAges": S.at(wv), "pAboveCeiling": {gid: S.glac_fail(wv, gid) for gid in ("pongola", "huronian")}})
        vq.append(S.quantiles(wv, (0.05, 0.5, 0.95)))
    with open(os.path.join(HERE, "synthesis_variants.csv"), "w") as f:
        f.write(",".join(["age_Ga"] + [f"{v['id']}_{c}" for v in variants for c in ("p05", "p50", "p95")]) + "\n")
        for j, a in enumerate(S.ages):
            f.write(",".join([f"{a:.3f}"] + [f"{x[k, j]:.1f}" for x in vq for k in range(3)]) + "\n")

    j34 = int(np.argmin(abs(S.ages - 3.4)))
    j43 = int(np.argmin(abs(S.ages - 4.3)))
    summary = {
        "n": int(S.N), "ess": round(float(ess)),
        "keyAges": S.at(w), "priorKeyAges": S.at(wp),
        "pAbove50At3_4": round(float(w @ (S.T[:, j34] > 50)), 4),
        "pAbove50At3_4Prior": round(float(wp @ (S.T[:, j34] > 50)), 4),
        "pBelow0At4_3": round(float(w @ (S.T[:, j43] < 0)), 3),
        "pImpactPosterior": round(float(w @ S.impact), 3),
        "pFourthGlaciationPrior": S.cfg["glaciations"]["episodes"]["huronian"]["makganyene"]["pSeparate"],
        "pFourthGlaciationPosterior": round(S.p_extra_glaciation(w, "huronian"), 3),
        "pAboveCeiling": {gid: S.glac_fail(w, gid)
                          for gid in S.cfg["glaciations"]["confidence"]},
        "pMethanePosterior": round(float(w @ (S.scen == "methane")), 3),
        "influence": influence, "variants": variants,
    }
    json.dump(summary, open(os.path.join(HERE, "synthesis_summary.json"), "w"), indent=1, ensure_ascii=False)

    print(f"{S.N} histories, effective sample size {ess:.0f}")
    show = lambda q: f"{q['med']} ({q['lo']} to {q['hi']})"
    print("age   prior: band median(s) (narrowest 90%)      posterior")
    for a in KEY_AGES:
        print(f"{a:4}  {show(summary['priorKeyAges'][f'{a:g}']):38} {show(summary['keyAges'][f'{a:g}'])}")
    print("P(>50 °C at 3.4 Ga): prior", summary["pAbove50At3_4Prior"], "posterior", summary["pAbove50At3_4"])
    print("P(too warm for the recorded ice):", summary["pAboveCeiling"])
    print("P(separate Makganyene glaciation): prior", summary["pFourthGlaciationPrior"], "posterior", summary["pFourthGlaciationPosterior"])
    print("P(<0 °C at 4.3 Ga):", summary["pBelow0At4_3"], " impact share", summary["pImpactPosterior"],
          " methane share", summary["pMethanePosterior"])
    for i in sorted(influence, key=lambda d: -abs(d["largestShift"])):
        print(f"  {i['label'][:55]:55} own {i['shiftAtOwnAge']:+5.1f}  max {i['largestShift']:+5.1f} at {i['largestShiftAge']}")
    for v in variants:
        print(" ", v["label"], "ess", v["ess"], v["pAboveCeiling"], {k: show(v["keyAges"][k]) for k in ("4.3", "3.4", "2.9", "2.3", "1.75")})


if __name__ == "__main__":
    main()

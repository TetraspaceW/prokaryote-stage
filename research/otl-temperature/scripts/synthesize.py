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
writes synthesis.csv, synthesis_variants.csv and synthesis_summary.json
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
        # and a fast wobble: excursions (glaciations and the like) that a long-term model smooths away
        w2, V2 = np.linalg.eigh(np.exp(-0.5 * (d / S["lengthShortGa"]) ** 2))
        g2 = rng.standard_normal((N, nA)) @ (V2 * np.sqrt(np.clip(w2, 0, None))).T
        self.T = T + amp[:, None] * growth[None, :] * g + S["sdShort"] * g2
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
            Tbar = self.cols(g["lo"], g["hi"]).mean(axis=1)
            L = (1 - q) + q * ndtr((G["ceiling"] - Tbar) / G["softness"])
            with np.errstate(divide="ignore"):
                L = np.maximum(L, 1e-300)
            out["glacial-" + gid] = (g["name"], (g["lo"] + g["hi"]) / 2, np.log(L))
        for f in self.cfg["floors"]:
            Tw = self.cols(f["lo"], f["hi"])
            if "except" in f:
                a = self.ages[(self.ages >= f["lo"] - 1e-9) & (self.ages <= f["hi"] + 1e-9)]
                Tw = Tw[:, ~((a >= f["except"][0] - 1e-9) & (a <= f["except"][1] + 1e-9))]
            stat = Tw.min(axis=1) if f["stat"] == "min" else Tw.mean(axis=1)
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

    def at(self, w, qs=(0.05, 0.5, 0.95)):
        idx = [int(np.argmin(abs(self.ages - a))) for a in KEY_AGES]
        q = self.quantiles(w, qs, idx)
        return {f"{a:g}": [round(float(v), 1) for v in q[:, k]] for k, a in enumerate(KEY_AGES)}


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
            f.write(",".join([f"{a:.2f}"] + [f"{v:.1f}" for v in q[:, j]] + [f"{mean[j]:.1f}"] +
                             [f"{v:.1f}" for v in qp[:, j]] + [f"{pb0[j]:.3f}", f"{pa40[j]:.3f}"]) + "\n")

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
                         "keyAges": S.at(wv), "pAboveCeiling": {gid: round(float(wv @ (S.cols(S.glac[gid]["lo"], S.glac[gid]["hi"]).mean(axis=1) > S.cfg["glaciations"]["ceiling"])), 3) for gid in ("pongola", "huronian")}})
        vq.append(S.quantiles(wv, (0.05, 0.5, 0.95)))
    with open(os.path.join(HERE, "synthesis_variants.csv"), "w") as f:
        f.write(",".join(["age_Ga"] + [f"{v['id']}_{c}" for v in variants for c in ("p05", "p50", "p95")]) + "\n")
        for j, a in enumerate(S.ages):
            f.write(",".join([f"{a:.2f}"] + [f"{x[k, j]:.1f}" for x in vq for k in range(3)]) + "\n")

    j34 = int(np.argmin(abs(S.ages - 3.4)))
    j43 = int(np.argmin(abs(S.ages - 4.3)))
    summary = {
        "n": int(S.N), "ess": round(float(ess)),
        "keyAges": S.at(w), "priorKeyAges": S.at(wp),
        "pAbove50At3_4": round(float(w @ (S.T[:, j34] > 50)), 4),
        "pAbove50At3_4Prior": round(float(wp @ (S.T[:, j34] > 50)), 4),
        "pBelow0At4_3": round(float(w @ (S.T[:, j43] < 0)), 3),
        "pImpactPosterior": round(float(w @ S.impact), 3),
        "pAboveCeiling": {gid: round(float(w @ (S.cols(S.glac[gid]["lo"], S.glac[gid]["hi"]).mean(axis=1) > S.cfg["glaciations"]["ceiling"])), 3)
                          for gid in S.cfg["glaciations"]["confidence"]},
        "pMethanePosterior": round(float(w @ (S.scen == "methane")), 3),
        "influence": influence, "variants": variants,
    }
    json.dump(summary, open(os.path.join(HERE, "synthesis_summary.json"), "w"), indent=1, ensure_ascii=False)

    print(f"{S.N} histories, effective sample size {ess:.0f}")
    print("age   prior 5/50/95        posterior 5/50/95")
    for a in KEY_AGES:
        print(f"{a:4}  {summary['priorKeyAges'][f'{a:g}']}   {summary['keyAges'][f'{a:g}']}")
    print("P(>50 °C at 3.4 Ga): prior", summary["pAbove50At3_4Prior"], "posterior", summary["pAbove50At3_4"])
    print("P(glacial-interval mean above ceiling):", summary["pAboveCeiling"])
    print("P(<0 °C at 4.3 Ga):", summary["pBelow0At4_3"], " impact share", summary["pImpactPosterior"],
          " methane share", summary["pMethanePosterior"])
    for i in sorted(influence, key=lambda d: -abs(d["largestShift"])):
        print(f"  {i['label'][:55]:55} own {i['shiftAtOwnAge']:+5.1f}  max {i['largestShift']:+5.1f} at {i['largestShiftAge']}")
    for v in variants:
        print(" ", v["label"], "ess", v["ess"], v["pAboveCeiling"], {k: v["keyAges"][k] for k in ("4.3", "3.4", "2.9", "2.3", "1.75")})


if __name__ == "__main__":
    main()

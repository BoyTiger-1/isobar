"""Model-selection for the boosted-trees model, using the 1972-1989 development
period ONLY. Results after 1990 are never looked at here. Run once; the chosen
variant is hard-coded in train_gbm.py. Output: results/dev_selection.json

Variants F-H fit the variance ratio (future RV^2 / trailing RV22^2) with gamma
deviance, which equals 2 x QLIKE, so the model targets the mean variance rather than
the median log-vol.

Why this exists: the first version (variant A, all 14 features, min_samples_leaf=200)
lost to plain HAR and even EWMA over 1972-2026. That was seen on the full period, so
the fix is chosen on 1972-1989 only, and 1990-2026 is reported separately as the
untouched holdout for the revised model.
"""
import json, os
os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from features import *
from train_gbm import random_portfolios, SEED, N_TRAIN_PORTS, STRIDE

DEV_YEARS = [1972, 1977, 1982, 1987]; DEV_END = 19900101
VARIANTS = {
 "F_gamma_all14_leaf5000": dict(gamma=True, drop=[], p=dict(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=5000, l2_regularization=1.0)),
 "G_gamma_volOnly_small": dict(gamma=True, drop=["y10","term","ret252","ret22","dd252","sbcorr66"], p=dict(max_iter=150, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=5000, l2_regularization=1.0)),
 "H_gamma_noLevels_leaf5000": dict(gamma=True, drop=["y10","term","ret252"], p=dict(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=5000, l2_regularization=1.0)),
 "A_all14_leaf200": dict(drop=[], p=dict(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, l2_regularization=1.0)),
 "B_all14_leaf5000": dict(drop=[], p=dict(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=5000, l2_regularization=1.0)),
 "C_noLevels_leaf5000": dict(drop=["y10","term","ret252"], p=dict(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=5000, l2_regularization=1.0)),
 "D_noLevels_small": dict(drop=["y10","term","ret252"], p=dict(max_iter=150, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=5000, l2_regularization=1.0)),
 "E_volOnly_small": dict(drop=["y10","term","ret252","ret22","dd252","sbcorr66"], p=dict(max_iter=150, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=5000, l2_regularization=1.0)),
}
m=load_market(); dates=np.asarray(m["dates"]); mf=market_features(m)
def build(ports):
    Xs,ys,ts=[],[],[]
    for w in ports:
        r=portfolio_returns(m,w); X=portfolio_features(r,mf); y=np.log(np.maximum(target_rv(r),1e-4))-X[:,1]
        Xs.append(X); ys.append(y); ts.append(np.arange(len(r)))
    return Xs,ys,ts
tr=build(random_portfolios(N_TRAIN_PORTS,SEED))
Xtr=np.vstack([x[WARMUP::STRIDE] for x in tr[0]]); ytr=np.concatenate([y[WARMUP::STRIDE] for y in tr[1]]); ttr=np.concatenate([t[WARMUP::STRIDE] for t in tr[2]])
val_ports=random_portfolios(20,SEED+1)+[{"MKT":1.0},{"BOND10":1.0},{"MKT":0.6,"BOND10":0.4}]
va=build(val_ports)
def qlike(lp,ly): q=np.exp(2*(ly-lp)); return q-np.log(q)-1
res={}
for name,v in VARIANTS.items():
    keep=[i for i,f in enumerate(FEATURES) if f not in v["drop"]]
    losses=[]; base=[]
    for k,yr in enumerate(DEV_YEARS):
        T=int(np.searchsorted(dates,yr*10000+101)); end=int(np.searchsorted(dates,(DEV_YEARS[k+1] if k+1<len(DEV_YEARS) else 1990)*10000+101))
        ok=(ttr+H<=T-1)&np.isfinite(ytr)
        g=v.get("gamma",False)
        est=HistGradientBoostingRegressor(loss="gamma" if g else "squared_error",early_stopping=False,random_state=0,**v["p"]).fit(Xtr[ok][:,keep],np.exp(2*ytr[ok]) if g else ytr[ok])
        for X,y in zip(va[0],va[1]):
            sl=slice(T,min(end,len(y)-H)); p=est.predict(X[sl][:,keep]); p=0.5*np.log(p) if g else p
            losses.append(qlike(X[sl,1]+p,X[sl,1]+y[sl])); base.append(qlike(X[sl,1],X[sl,1]+y[sl]))
    L=np.concatenate(losses); B=np.concatenate(base)
    res[name]={"qlike_median_logvol":float(L.mean()),"qlike_rv22_naive":float(B.mean()),"features":[FEATURES[i] for i in keep],"params":v["p"]}
    print(f"{name:22s} QLIKE {L.mean():.4f} (rv22 naive {B.mean():.4f})")
json.dump(res,open("results/dev_selection.json","w"),indent=1)

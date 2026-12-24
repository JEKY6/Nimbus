#!/usr/bin/env python3
"""Usage: python3 scripts/build-catalog.py nimbus-anime-catalog.json"""
import json,gzip,sys,os
src=json.load(open(sys.argv[1],encoding='utf-8'))['anime']
STATUS={'finished':'finished_airing','upcoming':'not_yet_aired'}
KEEP=['title','mean','popularity','num_list_users','num_scoring_users','media_type','num_episodes','start_season','start_date','rating','source','synopsis','genre_source']
names=lambda v:[x['name'] if isinstance(x,dict) else x for x in v or []]
out={}
for r in src:
    i=int(r.get('mal_id') or r['id'])
    o={k:r[k] for k in KEEP if r.get(k) not in (None,'')}
    o['id']=i; o['status']=STATUS.get(r.get('status'),r.get('status'))
    alt=r.get('alternative_titles') or {}
    o['alternative_titles']={k:v for k,v in alt.items() if v}
    pic=r.get('main_picture') or {}
    if pic: o['main_picture']={'large':pic.get('large') or pic.get('medium')}
    for k in ['genres','demographics','studios']:
        if r.get(k): o[k]=names(r[k])
    t=names(r.get('themes')) or names(r.get('tags'))
    if t: o['themes']=t
    out[i]=o
raw=json.dumps({'count':len(out),'anime':list(out.values())},ensure_ascii=False,separators=(',',':')).encode()
open(os.path.join(os.path.dirname(__file__),'../site/catalog/catalog.json.gz'),'wb').write(gzip.compress(raw,9,mtime=0))
print(len(src),len(out),len(raw))

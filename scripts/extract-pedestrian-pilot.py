"""Prepare the December 2026 public pedestrian pilot. Python 3.11+, osmium."""
import hashlib
import json
import sys
import time

import osmium
from pathlib import Path
src = Path(sys.argv[1])
assert src.stat().st_size == 295227395
start=time.time()
keys=set('highway footway entrance door barrier kerb access motor_vehicle access:conditional foot foot:conditional locked location bicycle cycleway sidewalk layer bridge tunnel indoor level building crossing opening_hours oneway:foot conveying wheelchair area construction service crossing:markings covered surface vehicle traffic_calming junction entrance:conditional access:foot disused railway route ramp steps ford private disused:highway'.split())
def extract(e):
    return {t.k:t.v for t in e.tags if t.k in keys or ':conditional' in t.k}
def inside(l):
    return -93.264 < l.lon < -93.244 and 44.968 < l.lat < 44.982
nodes={}
ways={}
proc=osmium.FileProcessor(str(src),osmium.osm.NODE)
stamp=proc.header.get('osmosis_replication_timestamp')
for n in proc:
    loc=n.location
    if inside(loc):
        nodes[n.id]={'p':[loc.lon,loc.lat], 't':extract(n),'v':n.version}
print('nodes',len(nodes), round(time.time()-start),flush=True)
for w in osmium.FileProcessor(str(src),osmium.osm.WAY).with_filter(osmium.filter.KeyFilter('highway','building','barrier','railway','access','indoor','foot')):
    if not w.nodes or not (w.nodes[0].ref in nodes or w.nodes[-1].ref in nodes or any(p.ref in nodes for p in w.nodes)):continue
    ways[w.id]={'n':[p.ref for p in w.nodes],'t':extract(w),'v':w.version}
print('ways',len(ways),round(time.time()-start),flush=True)
required={p for w in ways.values() for p in w['n'] if p not in nodes}
if required:
    for n in osmium.FileProcessor(str(src),osmium.osm.NODE).with_filter(osmium.filter.IdFilter(required)):
        nodes[n.id]={'p':[n.location.lon,n.location.lat], 't':extract(n),'v':n.version}
with src.open('rb') as f: sha=hashlib.file_digest(f,'sha256').hexdigest()
data=dict(snapshot=stamp,sha=sha,nodes=nodes,ways=ways)
print(stamp,sha,len(nodes),len(ways),len(required),round(time.time()-start))
with Path(sys.argv[2]).open('x') as out:
    json.dump(data, out, separators=(',', ':'))

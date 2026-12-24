"""GEO-002: static, bounded GTFS geometry for local experimental map matching."""
import argparse, collections, csv, datetime, gzip, hashlib, io, json, math, pathlib, shutil, tempfile, zipfile

CELL = 0.05
BUFFER = 0.003
MAX_TILE = 1_000_000
MAX_DECODED = 8_000_000
MAX_TOTAL = 24_000_000
MAX_POINTS = 4_000_000
MODES = {'0':'tram','1':'metro','2':'rail','3':'bus','6':'cable','7':'funicular'}
def rows(z, file):
    with z.open(file+'.txt') as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig', newline=''))
def raw(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',',':'), sort_keys=True).encode()
def sha(data):
    return hashlib.sha256(data).hexdigest()
def dist(a,b):
    return math.hypot((b[0]-a[0])*111320*math.cos(math.radians((a[1]+b[1])/2)),(b[1]-a[1])*111320)
def project_dist(p,a,b):
    scale=111320*math.cos(math.radians(p[1])); x=(b[0]-a[0])*scale;y=(b[1]-a[1])*111320
    ux=(p[0]-a[0])*scale;uy=(p[1]-a[1])*111320
    den=x*x+y*y;t=max(0,min(1,(ux*x+uy*y)/den)) if den else 0
    return math.hypot(ux-t*x,uy-t*y)
def simplify(points,tolerance=4):
    keep={0,len(points)-1}; stack=[(0,len(points)-1)]
    while stack:
        a,b=stack.pop()
        if b-a<2:continue
        far=max(range(a+1,b),key=lambda i:project_dist(points[i],points[a],points[b]))
        if project_dist(points[far],points[a],points[b])>tolerance:
            keep.add(far);stack.extend(((a,far),(far,b)))
    return [points[i] for i in sorted(keep)]
def cells(a,b):
    for x in range(math.floor((min(a[0],b[0])-BUFFER)/CELL),math.floor((max(a[0],b[0])+BUFFER)/CELL)+1):
        for y in range(math.floor((min(a[1],b[1])-BUFFER)/CELL),math.floor((max(a[1],b[1])+BUFFER)/CELL)+1):
            yield f'{x}_{y}'
def build(archive,out,day,line_index=None):
    out=pathlib.Path(out); tiles=collections.defaultdict(list); routes={}; groups={}
    counters=collections.defaultdict(collections.Counter)
    modes = {v['route_id']: v['mode'] for v in json.loads(pathlib.Path(line_index).read_bytes())['lines']} if line_index else {}
    stamp=day.replace('-','');weekday=datetime.date.fromisoformat(day).strftime('%A').lower()
    with zipfile.ZipFile(archive) as z:
        active=set()
        if 'calendar.txt' in z.namelist():
            active={r['service_id'] for r in rows(z,'calendar') if r['start_date']<=stamp<=r['end_date'] and r[weekday]=='1'}
        if 'calendar_dates.txt' in z.namelist():
            for r in rows(z,'calendar_dates'):
                if r['date']==stamp:
                    if r['exception_type']=='1':active.add(r['service_id'])
                    elif r['exception_type']=='2':active.discard(r['service_id'])
        if not active:raise ValueError('No active service on requested day')
        for r in rows(z,'routes'):
            mode=MODES.get(r['route_type'])
            if mode:routes[r['route_id']]=(modes.get(r['route_id'],mode),r.get('route_short_name') or r['route_id'])
        trip_counts=collections.Counter()
        for t in rows(z,'trips'):
            route=t['route_id']
            if route not in routes or t['service_id'] not in active:continue
            mode=routes[route][0];counters[mode]['courses']+=1
            shape=t.get('shape_id','')
            direction=t.get('direction_id','')
            if not shape or direction not in ('0','1'):
                counters[mode]['missing']+=1; continue
            trip_counts[(route,direction,shape)]+=1
        used={k[2] for k in trip_counts}
        shapes=collections.defaultdict(list);bad=set();count=0
        if 'shapes.txt' in z.namelist():
            for r in rows(z,'shapes'):
                sid=r['shape_id']
                if sid not in used:continue
                try:
                    lat=float(r['shape_pt_lat']);lon=float(r['shape_pt_lon']);seq=int(r['shape_pt_sequence'])
                    if not (45<=lat<=53 and -2<=lon<=9):raise ValueError('coordinate')
                except (ValueError,TypeError):
                    bad.add(sid);continue
                count+=1
                if count>MAX_POINTS:raise ValueError('GTFS shape points exceed budget')
                shapes[sid].append((seq,round(lon,6),round(lat,6)))
        for (route,direction,sid),n in sorted(trip_counts.items()):
            mode,label=routes[route];group=sorted(shapes.get(sid,[]))
            if sid in bad or len(group)<2 or len({p[0] for p in group})!=len(group):
                counters[mode]['invalid']+=n;continue
            pts=[(x,y) for _,x,y in group]
            pts=[p for i,p in enumerate(pts) if i==0 or p!=pts[i-1]]
            if len(pts)<2 or any(dist(a,b)>25000 for a,b in zip(pts,pts[1:])):
                counters[mode]['invalid']+=n;continue
            # Reuse identical direction-specific geometry regardless of source shape id.
            points=simplify(pts)
            ident=sha(raw([route,direction,points]))[:24]
            groups.setdefault(ident,(route,direction,mode,label,points))
            counters[mode]['valid']+=n
        for ident,(route,direction,mode,label,pts) in sorted(groups.items()):
            counters[mode]['geometries']+=1
            offset=0
            for a,b in zip(pts,pts[1:]):
                length=dist(a,b)
                if length<0.1:continue
                # Avoid large diagonal bounding boxes and cap the number of cells per segment.
                splits=max(1,math.ceil(length/500))
                for i in range(splits):
                    u=i/splits;v=(i+1)/splits
                    aa=(a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u)
                    bb=(a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v)
                    segment=[ident,route,direction,mode,label,round(offset+length*u,1),
                             round(aa[0]*1e6),round(aa[1]*1e6),round(bb[0]*1e6),round(bb[1]*1e6)]
                    for cell in cells(aa,bb):tiles[cell].append(segment)
                offset+=length
    if not tiles:raise ValueError('No valid GTFS geometry')
    out.parent.mkdir(parents=True,exist_ok=True)
    with open(archive,'rb') as f:source=hashlib.file_digest(f,'sha256').hexdigest()
    manifest={'schemaVersion':1,'cellDegrees':CELL,'serviceDate':day,'sourceSha256':source,'modes':{k:dict(v) for k,v in sorted(counters.items())},'tiles':{},'attribution':'Île-de-France Mobilités — GTFS','license':'https://cloud.fabmob.io/s/eYWWJBdM3fQiFNm'}
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        tmp=pathlib.Path(tmp);total=0
        for cell,segments in sorted(tiles.items()):
            data=raw({'schemaVersion':1,'sourceSha256':source,'cell':cell,'segments':segments})
            blob=gzip.compress(data,mtime=0);total+=len(blob)
            if len(data)>MAX_DECODED or len(blob)>MAX_TILE or total>MAX_TOTAL:raise ValueError('GEO-002 static payload budget exceeded')
            name=cell+'-'+sha(blob)[:16]+'.bin'
            (tmp/name).write_bytes(blob)
            manifest['tiles'][cell]={'file':name,'sha256':sha(blob),'bytes':len(blob),'decodedBytes':len(data)}
        manifest['totalCompressedBytes']=total
        (tmp/'manifest.json').write_bytes(raw(manifest))
        validate(tmp)
        if out.exists():shutil.rmtree(out)
        shutil.copytree(tmp,out)
    return manifest
def validate(root):
    root=pathlib.Path(root);m=json.loads((root/'manifest.json').read_bytes());total=0
    assert m['schemaVersion']==1 and m['cellDegrees']==CELL and m['tiles']
    for mode,c in m['modes'].items():
        assert c['courses']==sum(c.get(k,0) for k in ('valid','missing','invalid')), (mode,c)
    for cell,f in m['tiles'].items():
        blob=(root/f['file']).read_bytes(); total+=len(blob)
        assert len(blob)==f['bytes']<=MAX_TILE and sha(blob)==f['sha256']
        data=gzip.decompress(blob)
        assert len(data)==f['decodedBytes']<=MAX_DECODED
        d=json.loads(data)
        assert d['schemaVersion']==1 and d['sourceSha256']==m['sourceSha256'] and d['cell']==cell and d['segments']
        for s in d['segments']:
            assert len(s)==10 and s[2] in ('0','1') and s[3] in set(MODES.values())|{'rer','train','ter','shuttle'}
            assert isinstance(s[5],(int,float)) and s[5]>=0
    assert total==m['totalCompressedBytes']<=MAX_TOTAL
    return m
def main():
    p=argparse.ArgumentParser();p.add_argument('--archive',required=True);p.add_argument('--day',required=True);p.add_argument('--out',default='distribution/geo-multimodal');p.add_argument('--line-index');a=p.parse_args()
    m=build(a.archive,a.out,a.day,a.line_index);print('GEO002_DATA_OK',json.dumps({'tiles':len(m['tiles']),'bytes':m['totalCompressedBytes'],'modes':m['modes']},ensure_ascii=False))
if __name__=='__main__':main()

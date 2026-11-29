import csv,io,sys,unittest,json,subprocess
import datetime as dt
from unittest.mock import patch
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build_opportunities import tourism_categories,periods,osm_rows,paris_rows,safe_url,text
from build_opportunities import download_osm,OSM_ENDPOINTS
class Opportunities(unittest.TestCase):
    def test_osm_falls_back_after_network_failure(self):
        raw=json.dumps({'elements':[{'type':'node','id':1,'lat':48.85,'lon':2.35,'tags':{'amenity':'library'}}]}).encode()
        with patch('build_opportunities.subprocess.run',side_effect=[
            subprocess.CalledProcessError(7,['curl'],stderr=b'Network unreachable'),
            subprocess.CompletedProcess(['curl'],0,stdout=raw,stderr=b''),
        ]) as run:
            body,endpoint=download_osm()
        self.assertEqual(body,raw);self.assertEqual(endpoint,OSM_ENDPOINTS[1]);self.assertEqual(run.call_count,2)
    def test_osm_partial_response_is_not_accepted(self):
        raw=json.dumps({'elements':[{'type':'node','id':2,'lat':48.85,'lon':2.35,'tags':{'amenity':'library'}}]}).encode()
        partial=b'{"remark":"runtime timeout","elements":[{"type":"node","id":1}]}'
        with patch('build_opportunities.subprocess.run',side_effect=[
            subprocess.CompletedProcess(['curl'],0,stdout=partial,stderr=b''),
            subprocess.CompletedProcess(['curl'],0,stdout=raw,stderr=b''),
        ]):
            body,endpoint=download_osm()
        self.assertEqual(body,raw);self.assertEqual(endpoint,OSM_ENDPOINTS[1])
    def test_osm_all_failures_are_explicit(self):
        with patch('build_opportunities.subprocess.run',side_effect=subprocess.TimeoutExpired(['curl'],190)):
            with self.assertRaisesRegex(RuntimeError,'No complete regional OSM response'):
                download_osm()
    def test_categories(self):
        prefix='https://www.datatourisme.fr/ontology/core#'
        self.assertEqual(tourism_categories(prefix+'Hotel|'+prefix+'Accommodation'),['sleep'])
        self.assertEqual(tourism_categories(prefix+'Cinema'),[])
        self.assertEqual(tourism_categories(prefix+'SwimmingPool'),['sport'])
    def test_reversed_dates_rejected(self):
        self.assertEqual(periods('2026-11-08<->2026-04-18'),[])
        self.assertEqual(periods('2026-11-08<->2026-11-09'),[['2026-11-08','2026-11-09']])
    def test_markup_and_url(self):
        self.assertEqual(text('<b>Lieu</b> &amp; parc'),'Lieu & parc')
        self.assertEqual(safe_url('javascript:alert(1)'),'')
        self.assertEqual(safe_url('https://a:b@example.org'),'')
    def test_private_access_and_nonpotable_excluded(self):
        base={'id':1,'type':'node','lat':48.85,'lon':2.35,'tags':{'amenity':'toilets'}}
        self.assertEqual(len(osm_rows({'elements':[base]})),1)
        base['tags']['access']='private';self.assertEqual(osm_rows({'elements':[base]}),[])
        base['tags']={'amenity':'drinking_water','drinking_water':'no'};self.assertEqual(osm_rows({'elements':[base]}),[])
        with self.assertRaises(ValueError):osm_rows({'remark':'runtime timeout','elements':[]})
    def test_closed_equipment_and_distinct_coordinates(self):
        r={'geo_point_2d':{'lat':48.85,'lon':2.35},'statut':'Hors service','adresse':'Rue'}
        self.assertEqual(paris_rows('sanisettesparis',[r]),[])
        r['statut']='En service';other={**r,'geo_point_2d':{'lat':48.86,'lon':2.35}}
        rows=paris_rows('sanisettesparis',[r,other]);self.assertNotEqual(rows[0]['id'],rows[1]['id'])
if __name__=='__main__':unittest.main()


class Resilience(unittest.TestCase):
    def setUp(self):
        import build_opportunities as b
        self.b=b
        self.manifest,self.rows=b.previous_snapshot(Path('distribution/opportunities'))
        self.attempt=(dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=1)).isoformat()
    def test_all_sources_fail_without_losing_rows_or_dates(self):
        for name in self.manifest['sources']:
            rows,meta=self.b.acquire_source(name,lambda: (_ for _ in ()).throw(TimeoutError()),self.manifest,self.rows,self.attempt)
            self.assertEqual(rows,[r for r in self.rows if r['source']==name])
            self.assertEqual(meta['collectedAt'],self.manifest['sources'][name].get('collectedAt',self.manifest['collectedAt']))
            self.assertEqual(meta['status'],'fallback')
    def test_empty_source_and_bad_records_fall_back(self):
        for values in [[],[{**self.rows[0],'lat':0}]]:
            rows,meta=self.b.acquire_source('osm',lambda:(values,{}),self.manifest,self.rows,self.attempt)
            self.assertEqual(meta['status'],'fallback');self.assertTrue(rows)
    def test_missing_cache_is_explicit(self):
        with self.assertRaisesRegex(RuntimeError,'without verified fallback'):
            self.b.acquire_source('osm',lambda: (_ for _ in ()).throw(TimeoutError()),None,[],self.attempt)
    def test_corrupt_snapshot_rejected(self):
        import tempfile,shutil
        with tempfile.TemporaryDirectory() as tmp:
            target=Path(tmp)/'opportunities';shutil.copytree('distribution/opportunities',target)
            (target/'health.json').write_bytes(b'{}')
            with self.assertRaisesRegex(ValueError,'Corrupt previous'):
                self.b.previous_snapshot(target)
    def test_fresh_source_can_replace_only_itself(self):
        source_rows=[r for r in self.rows if r['source']=='osm']
        rows,meta=self.b.acquire_source('osm',lambda:(source_rows, self.manifest['sources']['osm']),self.manifest,self.rows,self.attempt)
        self.assertEqual(rows,source_rows);self.assertEqual(meta['collectedAt'],self.attempt);self.assertEqual(meta['status'],'fresh')

    def test_complete_outage_rebuild_keeps_dates_and_every_record(self):
        import tempfile,shutil
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);shutil.copytree('distribution/opportunities',root/'distribution/opportunities')
            old=json.loads((root/'distribution/opportunities/manifest.json').read_bytes())
            with patch.object(self.b,'ROOT',root),patch.object(self.b,'download',side_effect=TimeoutError()),patch.object(self.b,'download_osm',side_effect=RuntimeError('No complete regional OSM response')),patch('sys.argv',['build_opportunities.py']):
                self.b.main()
            new=json.loads((root/'distribution/opportunities/manifest.json').read_bytes())
            self.assertEqual(new['collectedAt'],old['collectedAt'])
            self.assertEqual(new['categories'],old['categories'])
            self.assertTrue(all(m['status']=='fallback' for m in new['sources'].values()))

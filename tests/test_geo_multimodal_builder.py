import csv, io, json, pathlib, sys, tempfile, unittest, zipfile
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
from build_geo_multimodal import build,validate,sha

class GeoData(unittest.TestCase):
    def fixture(self,path):
        with zipfile.ZipFile(path,'w') as z:
            def write(name,rows):
                stream=io.StringIO();csv.writer(stream).writerows(rows);z.writestr(name+'.txt',stream.getvalue())
            write('routes',[['route_id','route_type','route_short_name'],['B','3','12'],['T','0','T2'],['M','1','M1'],['R','2','RER A'],['C','6','C'],['F','7','F']])
            write('calendar_dates',[['service_id','date','exception_type'],['day','20261224','1']])
            trips=[['route_id','trip_id','shape_id','direction_id'],['B','b1','s','0'],['B','b2','s','0'],['T','t','s','1'],['M','m','s','0'],['R','r','s','0'],['C','c','s','0'],['F','f','s','0'],['B','missing','','0'],['B','bad','broken','0'],['B','unknown','s','']]
            write('trips',[trips[0]+['service_id']]+[r+['day'] for r in trips[1:]])
            write('shapes',[['shape_id','shape_pt_lat','shape_pt_lon','shape_pt_sequence'],['s','48.81','2.31','1'],['s','48.81','2.315','3'],['s','48.81','2.33','6'],['broken','bad','2.33','1']])
    def test_build_coverage_and_integrity(self):
        with tempfile.TemporaryDirectory() as d:
            base=pathlib.Path(d);archive=base/'input.zip';out=base/'output';self.fixture(archive)
            m=build(archive,out,'2026-12-24')
            self.assertEqual(m['modes']['bus']['courses'],5)
            self.assertEqual(m['modes']['bus']['valid'],2)
            self.assertEqual(m['modes']['bus']['missing'],2)
            self.assertEqual(m['modes']['bus']['invalid'],1)
            self.assertEqual(m['modes']['bus']['geometries'],1)
            self.assertEqual(set(m['modes']),{'bus','tram','metro','rail','cable','funicular'})
            self.assertEqual(m['sourceSha256'],sha(archive.read_bytes()))
            self.assertEqual(validate(out),m)
            f=out/next(iter(m['tiles'].values()))['file'];f.write_bytes(f.read_bytes()+b'x')
            with self.assertRaises(AssertionError):validate(out)
    def test_repeat_deterministic(self):
        with tempfile.TemporaryDirectory() as d:
            base=pathlib.Path(d);archive=base/'input.zip';self.fixture(archive)
            m=build(archive,base/'output','2026-12-24')
            self.assertEqual(m,build(archive,base/'output','2026-12-24'))
if __name__=='__main__':unittest.main()

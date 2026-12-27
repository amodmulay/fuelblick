#!/usr/bin/env python3
"""Writes data/parking.geojsonseq: every OpenStreetMap amenity=parking in Germany, from the newest Overture Maps release (ODbL).

Overture republishes OSM about monthly as public files on S3, so only the needed parts are read: about a minute, no Docker, no key.
Run from the repo root: pip install pyarrow shapely && npm run parking:extract
"""
import json
import os

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import shapely

proxy = os.environ.get('HTTPS_PROXY')
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', **({'proxy_options': proxy} if proxy else {}),
                     **({'tls_ca_file_path': os.environ['SSL_CERT_FILE']} if os.environ.get('SSL_CERT_FILE') else {}))
root = max(f.path for f in s3.get_file_info(fs.FileSelector('overturemaps-us-west-2/release')) if f.type == fs.FileType.Directory)
print('release', root.rsplit('/', 1)[1])
table = lambda path, where, cols: ds.dataset(f'{root}/{path}/', filesystem=s3, format='parquet').to_table(filter=where, columns=cols)

land = table('theme=divisions/type=division_area', (pc.field('country') == 'DE') & (pc.field('subtype') == 'country') & (pc.field('class') == 'land'), ['geometry'])
germany = shapely.union_all(shapely.from_wkb(land['geometry'].to_pylist()))
shapely.prepare(germany)

box = (pc.field('bbox', 'xmin') < 15.1) & (pc.field('bbox', 'xmax') > 5.8) & (pc.field('bbox', 'ymin') < 55.1) & (pc.field('bbox', 'ymax') > 47.2)
rows = table('theme=base/type=infrastructure', box & (pc.field('class') == 'parking'), ['geometry', 'names', 'source_tags', 'sources'])
geo = shapely.from_wkb(rows['geometry'].to_pylist())
inside = shapely.contains(germany, shapely.centroid(geo))
rows, geo = rows.filter(pa.array(inside)), geo[inside]

os.makedirs('data', exist_ok=True)
with open('data/parking.geojsonseq', 'w', encoding='utf-8') as out:
    for r, g in zip(rows.select(['names', 'source_tags', 'sources']).to_pylist(), geo):
        tags = {**dict(r['source_tags'] or []), 'amenity': 'parking'}
        if (r['names'] or {}).get('primary'):
            tags.setdefault('name', r['names']['primary'])
        osm = r['sources'][0]['record_id'].split('@')[0]  # "w820381072@1"
        if osm[0] == 'r':
            osm = f'a{int(osm[1:]) * 2 + 1}'  # relation, in the osmium area numbering that featureToEl reads
        out.write(json.dumps({'type': 'Feature', 'id': osm, 'geometry': json.loads(shapely.to_geojson(g)), 'properties': tags}, ensure_ascii=False) + '\n')
print(f'wrote data/parking.geojsonseq ({len(rows)} parking elements in Germany)')

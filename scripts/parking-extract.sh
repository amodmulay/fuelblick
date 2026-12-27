#!/usr/bin/env bash
# Writes data/parking.geojsonseq (every amenity=parking in Germany) from the Geofabrik extract (ODbL), which is downloaded once and
# shared with amenities-extract.sh. Run from the repo root in Git Bash. Needs Docker (osmium runs in a container).
set -euo pipefail
mkdir -p data
[ -f data/germany-latest.osm.pbf ] || curl -L -C - --fail -o data/germany-latest.osm.pbf https://download.geofabrik.de/europe/germany-latest.osm.pbf
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W 2>/dev/null || pwd):/work" debian:stable-slim sh -c '
  apt-get update -qq >/dev/null && apt-get install -y -qq --no-install-recommends osmium-tool >/dev/null &&
  osmium tags-filter /work/data/germany-latest.osm.pbf nwr/amenity=parking -o /work/data/parking.osm.pbf --overwrite &&
  osmium export /work/data/parking.osm.pbf -f geojsonseq -x print_record_separator=false --add-unique-id=type_id --geometry-types=point,polygon -o /work/data/parking.geojsonseq --overwrite'
ls -lh data/parking.geojsonseq

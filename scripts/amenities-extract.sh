#!/usr/bin/env bash
# Downloads the Geofabrik extract of Germany (ODbL) and writes data/amenities.geojsonseq with fuel stations and
# nearby amenities. Run from the repo root in Git Bash. Needs Docker (osmium runs in a container, nothing is installed here).
set -euo pipefail
mkdir -p data
[ -f data/germany-latest.osm.pbf ] || curl -L -C - --fail -o data/germany-latest.osm.pbf https://download.geofabrik.de/europe/germany-latest.osm.pbf
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W):/work" debian:stable-slim sh -c '
  apt-get update -qq >/dev/null && apt-get install -y -qq --no-install-recommends osmium-tool >/dev/null &&
  osmium tags-filter /work/data/germany-latest.osm.pbf nw/amenity=fuel nw/shop nw/amenity=car_wash,cafe,toilets,charging_station,restaurant,fast_food,marketplace -o /work/data/filtered.osm.pbf --overwrite &&
  osmium export /work/data/filtered.osm.pbf -f geojsonseq -x print_record_separator=false --add-unique-id=type_id --geometry-types=point,polygon -o /work/data/amenities.geojsonseq --overwrite'
ls -lh data/filtered.osm.pbf data/amenities.geojsonseq

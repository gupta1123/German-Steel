#!/bin/sh
# Local BRouter with OSM road data for the two 5-degree tiles covering Gujarat.
set -eu
cd "$(dirname "$0")/.."
mkdir -p .local-routing/segments4
cd .local-routing
version=1.7.10
dir=brouter-$version
download() {
  curl --fail --location --retry 3 --output "$2.part" "$1"
  mv "$2.part" "$2"
}
if [ ! -f "$dir/$dir-all.jar" ]; then
  download "https://github.com/abrensch/brouter/releases/download/v$version/$dir.zip" brouter.zip
  echo '023fec3ba997758e8cd7ab9e1bae52e962af3f00b57683e3de86b84ffad01532  brouter.zip' | shasum -a 256 -c -
  unzip -qo brouter.zip
fi
for tile in E65_N20 E70_N20; do
  if [ ! -s "segments4/$tile.rd5" ] || [ "${1:-}" = "--refresh" ]; then
    download "https://brouter.de/brouter/segments4/$tile.rd5" "segments4/$tile.rd5"
  fi
done
cd "$dir"
echo 'Local Gujarat routing on 127.0.0.1:17777'
# BRouter logs request URLs. Avoid retaining GPS coordinates in terminal logs.
exec java -Xmx384m -cp "$dir-all.jar:lib/*" btools.server.RouteServer ../segments4 profiles2 custom 17777 2 127.0.0.1 >/dev/null

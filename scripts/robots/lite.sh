#!/bin/bash
# Light versions (<name>.lite.glb) of the converted robots: used at a distance, for shadows and for ghosts.
# Run after convert.py. The numbers are the share of triangles to keep.
cd "$(dirname "$0")/../../public/media/world/robots" || exit 1
for x in rp1:0.2 go2:0.3 duck:0.28 stretch:0.45 so101:0.6; do
  n=${x%%:*}; [ -f "$n.glb" ] || { echo "$n.glb is missing, skipped"; continue; }
  npx -y gltfpack@1.3.0 -i "$n.glb" -o "$n.lite.glb" -kn -km -cc -vp 12 -vn 8 -si "${x##*:}" -sp -se 0.04 2>/dev/null >&2 && ls -l "$n.lite.glb" | awk '{print $9, int($5/1024) " KB"}'
done

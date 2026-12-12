#!/bin/sh
# Refà vendor/three/three-vista3d.min.js: només les peces de three.js que fa servir vista3d.js.
# Cal Node. S'executa a mà, un sol cop (o en canviar de versió de three.js).
set -e
D=$(mktemp -d); cd "$D"
npm init -y >/dev/null; npm i three@0.187.0 esbuild >/dev/null
cat > entry.js <<'JS'
export { Scene, PerspectiveCamera, WebGLRenderer, BufferGeometry, BufferAttribute, Float32BufferAttribute, Mesh, MeshBasicMaterial, CanvasTexture, Sprite, SpriteMaterial, Color, SRGBColorSpace, LinearMipmapLinearFilter, LinearFilter, Vector3, Group, ConeGeometry, CylinderGeometry, DoubleSide, Fog } from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
JS
npx esbuild entry.js --bundle --minify --format=esm --legal-comments=none --outfile=out.js
cd - >/dev/null
( printf '/* three.js r187 (MIT, © 2010-2025 three.js authors) — subconjunt minificat per a vista3d.js: Scene, WebGLRenderer, OrbitControls… Refer: scripts/vista3d_three.sh */\n'; cat "$D/out.js" ) > vendor/three/three-vista3d.min.js

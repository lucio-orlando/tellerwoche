#!/bin/sh
# Bundles a script of this folder and runs it: scripts/run.sh <name> [arguments]. npm finds esbuild for it.
set -eu
name=$1
shift
esbuild "scripts/$name.ts" --bundle --platform=node --target=node24 --format=esm --packages=external --outfile="dist/$name.mjs"
exec node "dist/$name.mjs" "$@"

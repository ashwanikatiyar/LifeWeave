#!/bin/sh
# Builds the page that runs as a claude.ai artifact: build-artifact.sh <artifact url> <new folder>
set -e
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here/../apps/standalone"
VITE_ARTIFACT_URL="$1" npx vite build --outDir "$2"
node "$here/text-packs.mjs" "$2"

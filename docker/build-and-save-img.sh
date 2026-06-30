#!/usr/bin/env sh
set -eu

IMAGE_NAME="clonecounter"
OUTPUT="clonecounter.img"

echo "[1/2] Building image: $IMAGE_NAME"
docker build -f "Dockerfile" --no-cache -t "$IMAGE_NAME" "."

echo "[2/2] Saving image to: $OUTPUT"
docker save -o "$OUTPUT" "$IMAGE_NAME"
chmod +r "$OUTPUT"
echo "Done. Saved: $OUTPUT"


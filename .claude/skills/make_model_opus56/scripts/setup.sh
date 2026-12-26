#!/bin/bash
# setup.sh <folder>: a Python with Blender in it (bpy), for the art/ scripts. Prints the Python to use.
set -e
[ -n "$1" ] || { echo "usage: setup.sh <folder for the venv, outside the repo>"; exit 1; }
if [ ! -x "$1/bin/python" ]; then
  if command -v uv > /dev/null; then uv venv -q --python 3.13 "$1"; else python3.13 -m venv "$1"; fi
fi
want="bpy==5.3.1 numpy scipy pillow numba"
if command -v uv > /dev/null; then uv pip install -q --python "$1/bin/python" $want; else "$1/bin/python" -m pip install -q $want; fi
"$1/bin/python" -c "import bpy, numba, scipy, PIL; print('Blender', bpy.app.version_string)"
echo "$(cd "$1" && pwd)/bin/python"

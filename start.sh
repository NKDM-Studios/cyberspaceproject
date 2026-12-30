#!/bin/sh
# Starts this node and opens it in the browser. The first start asks for a name there.
exec node --no-warnings "$(dirname "$0")/src/node/serve.mjs" --ask --open "$@"

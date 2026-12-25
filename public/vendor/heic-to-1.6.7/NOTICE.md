heic-to 1.6.7, CSP build, from https://github.com/hoppergee/heic-to .
Downloaded from the pinned npm package heic-to@1.6.7. Bundled libheif 1.23.7.

LGPL-3.0 (see LICENSE in this folder). The package declares LGPL-3.0 because it
bundles libheif, which is LGPL. This copy is unmodified and is loaded on demand
as a separate worker, never compiled into the application bundle, so it can be
replaced with another copy of the same library without rebuilding anything —
which is what the LGPL requires. Conversion runs locally in the worker.

An earlier version of this file said "MIT license retained". That was wrong.

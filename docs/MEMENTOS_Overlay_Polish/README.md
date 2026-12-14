# Overlay-only integration kit
Prepared from retrieved integration/master-system sources. The previous package changed icon/header styling but did not remove the duplicate embedded overview. This kit contains a five-file TSX patch plus new CSS targeting real overlay components. The patch was successfully applied to a scratch copy of retrieved source files; full application typecheck, browser testing and deployment were not performed here.

Copy the new overlay CSS to frontend/src/components/overlay-polish.css. Run git apply --check docs/MEMENTOS_Overlay_Polish/overlay.patch; if clean apply it, otherwise merge its changes against actual HEAD. Import the CSS last in main.tsx. Read CURSOR.md for visual and functional acceptance criteria. It is not a replacement app.

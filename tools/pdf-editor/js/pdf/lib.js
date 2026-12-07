// pdf-lib (MIT, vendor/pdf-lib) loaded on first use, so the page itself starts fast.
// Works in the browser and in Node (tests) because the path is relative to this module.
let lib = null;
export function loadPdfLib() {
  lib ||= import("../../vendor/pdf-lib/pdf-lib.esm.min.js");
  return lib;
}

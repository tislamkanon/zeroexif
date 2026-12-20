// Public surface of the cleaning engine. The UI (src/js/app.js) imports only these.
// The .ts files in this folder are the original, tested parsers. Do not edit them
// unless you re-run the privacy checks described in README.md.
export {
  stripJpegMetadata,
  stripImageMetadata,
  stripGifMetadata,
  stripPdfMetadata,
  stripDocxMetadata,
  stripContainerMetadata,
} from "./stripMetadata.ts";
export { inspectRasterAnimation } from "./imageAnimation.ts";
export { default as JSZip } from "jszip";

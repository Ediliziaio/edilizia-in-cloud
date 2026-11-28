# Lettura locale delle planimetrie

Il worker della pagina carica dalla stessa origine i seguenti componenti.

- [tesseract-wasm 0.11.0](https://www.npmjs.com/package/tesseract-wasm/v/0.11.0), © 2022 Robert Knight e contributori. Modulo ESM e due build WebAssembly originali del [pacchetto npm](https://registry.npmjs.org/tesseract-wasm/-/tesseract-wasm-0.11.0.tgz), con selezione di SIMD quando disponibile. Licenza BSD-2-Clause in LICENSE-tesseract-wasm.txt.
- [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) e [Comlink](https://github.com/GoogleChromeLabs/comlink), incorporati nel pacchetto, sono distribuiti con licenza Apache 2.0. Il modulo conserva la nota di copyright Google LLC per Comlink. Il testo della licenza è in LICENSE-Apache-2.0.txt.
- [Leptonica](https://github.com/DanBloomberg/leptonica), incorporata nella build WebAssembly, è distribuita con la licenza riportata in LICENSE-Leptonica.txt.
- [Modello italiano tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/blob/4.1.0/ita.traineddata), binario originale, licenza Apache 2.0.

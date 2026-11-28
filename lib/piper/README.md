# Onderdelen voor de ingebouwde stemmen

Deze bestanden worden alleen geladen als iemand een ingebouwde stem gebruikt.

| Bestand | Herkomst | Licentie |
|---|---|---|
| `piper_phonemize.js`, `.wasm`, `.data` | [@diffusionstudio/piper-wasm 1.0.0](https://www.npmjs.com/package/@diffusionstudio/piper-wasm): [piper-phonemize](https://github.com/rhasspy/piper-phonemize) met [espeak-ng](https://github.com/espeak-ng/espeak-ng) en de espeak-ng-taalgegevens, gebouwd naar WebAssembly | piper-phonemize: MIT; espeak-ng: GPL-3.0-or-later (broncode: https://github.com/espeak-ng/espeak-ng) |
| `ort.wasm.min.js`, `ort-wasm-simd.wasm`, `ort-wasm.wasm` | [onnxruntime-web 1.18.0](https://www.npmjs.com/package/onnxruntime-web) | MIT (`LICENSE-onnxruntime.txt`) |

De stemmodellen zelf staan hier niet in. De app haalt ze bij de eerste keer op van
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) en bewaart ze op het apparaat:

- `en_GB-cori-medium`: Piper (MIT), getraind op de Hi-Fi Multi-Speaker English TTS Dataset van NVIDIA (CC BY 4.0)
- `en_US-libritts_r-medium`, spreker 533: Piper (MIT), getraind op LibriTTS-R (Koizumi et al., Google; CC BY 4.0), afgeleid van LibriVox-opnames uit het publiek domein

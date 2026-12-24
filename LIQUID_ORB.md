# ORBIT Liquid Light Orb V1

Original liquid-light visual implementation based on the provided dark, glass-orb design reference (not a copy of the reference application's interface). ORBIT's own Persian RTL layout uses a luminous magenta/violet/cyan sphere, intertwined soft ribbons, understated waveform, central microphone, text keyboard and cancel/reconnect action. No image texture, particles, mechanical rings, or model download is required.

## Architecture
- `liquid-orb.js`: isolated custom element, WebGL 1 / GLSL ES 1.00, procedural glass highlights and ribbons, CSS fallback (also used on context loss), 30 FPS target, bounded device pixel ratio/resolution, adaptive quality, reduced-motion support and hidden-page pause.
- `index.tsx`: hosts the new element and exposes six state signals: idle, listening, thinking, speaking, interrupted, disconnected/error. Thinking is inferred from voice activity or submitted text until model response/turn completion, not a server-reported model thinking event. The visual keeps its main palette in all states.
- The already existing input/output gain nodes are tapped by passive AnalyserNodes. The nodes have no destination; the original capture script processor, PCM payload, Gemini model, WebSocket protocol, audio decoding, output gain and playback scheduling remain the same. No extra microphone, audio context or voice connection is added. RMS and frequency bins drive pulse and waveform.
- Keyboard uses the existing session's `sendClientContent` command. Cancel explicitly ends the current conversation and reconnects, preventing late audio from a cancelled session. The stage-by-stage microphone diagnostic is retained, and permission errors remain visible.

## Verification
Base: `534ba7df8a65dc35c527cefbfa796c5e75bd93ea` on `implementation/android-webview-foundation`.
- `npm ci`: succeeded.
- `npm run test:orb`: 3/3 tests passed (six mode precedence, RMS smoothing, passive analyser attachment and release).
- `npm run lint`: passed.
- `npm run build`: passed.
- Headless Chromium (SwiftShader, mobile 390×844): compiled WebGL shader; inspected rendered mobile UI; no page overflow or uncaught errors. Mocked Live transport exercised text submission via the existing command, thinking -> idle, silent PCM playback -> speaking -> idle, interruption, cancel/reconnect, microphone permission denial diagnosis, and CSS fallback with WebGL unavailable.

## Reproduce
```sh
npm ci
npm run test:orb
npm run lint
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```

Optional headless Chromium smoke test (Linux x64 desktop/CI; no changes to app dependencies): in another terminal, copy `tests/liquid-orb.browser.mjs` to a temporary directory, install `@sparticuz/chromium` and `puppeteer-core` there and run the copied script while the preview is running. It exercises the app with mocked transport; it writes a screenshot to `/tmp/orbit-mobile.png`.

## Device acceptance checklist (not yet run)
1. Use the existing Termux server and Android WebView connection as documented in `android/README.md`. No Android native changes are required.
2. Connect real Gemini Live with your existing server configuration. Confirm the connection indicator; grant the microphone permission once using the existing mic button.
3. Speak Persian: confirm voice capture, waveform movement, model response, real-output waveform and audio playback. Check the existing staged diagnostics if capture fails.
4. Stop recording, send a keyboard message, and cancel/reconnect. Verify no late playback from the cancelled session.
5. Check rotation, low battery/thermal loading, switching apps, and actual frame cadence on the target device. The 30 FPS value is a target, not a measured phone result.

The live Gemini service, hardware microphone, and physical Android WebView have not been tested in the headless environment. This feature does not claim to resolve the existing audio diagnostics issue or match the reference pixel-for-pixel.

## V3 — procedural glass material upgrade

Branch `feature/liquid-glass-orb-v3-material` is based on V2 (`d2e3e74`), not the separate optional reference-image V3 experiment. Only the procedural shader and CSS fallback material change at runtime.

- Fresnel-weighted ribbon refraction, a small depth offset for the rear ribbon, and a shared smooth coordinate warp give the existing internal layers more separation and fluidity.
- A narrow, color-tinted inner rim and softer surface reflection suggest glass thickness while reducing center opacity. The existing magenta/violet/blue/cyan palette, host sizing, sphere radius, halo and audio pulse formula are preserved.
- Still one WebGL 1 draw call, no textures, extra render targets, geometry, dependencies, or audio nodes. The existing 30 FPS target, resolution cap (520 px), adaptive quality, hidden-page pause and reduced-motion behavior are unchanged. The optical effects are approximations, not physically traced refractions.
- V2's mode selection, passive meter, RMS smoothing, phase clock, gain nodes, audio engine, microphone, Live transport and playback code are unchanged.

Verification: `npm ci`, `npm run test:orb` (3/3), `npm run lint`, and `npm run build` succeeded. The extended Chromium smoke test passed at 390×844 with SwiftShader (mock transport), including actual framebuffer alpha, animated internal ribbons, bounded resolution and audio-level-driven silhouette expansion. At the sampled idle phase, 58.3% of the central test region had alpha below 115/255; the high-alpha radius expanded from 0.328 to 0.384 of the canvas width for the same phase at full energy. The test also retained the existing conversation state, silent PCM playback, permission diagnostic, and CSS fallback checks. Framebuffer readback is test-only and is not used at runtime.

For an installed Chromium, the optional browser test also accepts `CHROMIUM_PATH=/path/to/chromium`; the default temporary-browser installation still works as described above.

Physical Android WebView GPU cost, microphone and live Gemini behavior remain device acceptance checks; these were not measured against the real device.

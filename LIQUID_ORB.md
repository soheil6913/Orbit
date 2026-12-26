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

## V3 — local reference image (optional)
V3 uses the actual user-selected square WebP at `public/orbit-reference.webp`, with no image recoloring or geometric distortion at idle. For a real input/output audio envelope the reference scales uniformly and changes brightness modestly, then settles. The internal ribbons are part of the still image; they are not separate animated 3D objects. The outer black margin is feathered to the app's background. V2 WebGL/CSS rendering remains available if the image is absent or fails decoding. Reduced-motion disables the audio pulse. The original gain nodes and Gemini transport are unchanged.

The public repository deliberately does **not** contain the reference image. Install the privately delivered `orbit-reference.webp` under `public/` before building (the path is ignored by Git); Vite copies it unchanged into `dist/`. The delivered WebP is 1536×1536, 53,106 bytes, SHA-256 `abed7e6264d9cd5f88a8743baee54fd0726aba2e6e0d6f4c2eb918840168c356`.

V3 verification: 5/5 Node unit tests passed (original three, image appearance/energy and reduced motion, image/fallback selection). The existing headless browser smoke test described above assumes the optional local reference image is absent. V3 build and actual Android WebView reference rendering/audio remain device acceptance checks. When installed, `GET /orbit-reference.webp` must return the WebP bytes, not HTML fallback.


## V4 — Reference Flow (real interior motion)

The user's existing local WebP remains the idle image. A separate, transparent
WebGL 1 overlay samples a working texture of that same image with bounded
counter-moving UV waves. The displacement and overlay fade out before the
glass rim; the original rim and background stay visible below it. The 2D
deformation follows the unchanged passive input/output meter, settles back
to the reference at silence and respects reduced motion. This is not an
independently modeled three-dimensional ribbon simulation.

The flow renderer uses one draw call per active frame, a 1024px mipmapped
working texture and the existing 30 FPS target, adaptive quality and 520px
render cap. Wave angles are bounded to maintain precision on mobile GPUs.
Missing WebGL/context loss keeps the original reference visible with the
previous scale/brightness fallback; a missing image still uses the existing
procedural fallback. Inspect `data-reference-renderer` (flow or static) and
`data-reference-flow` during real audio on Android.

### Verification

- `npm ci`, `npm run test:orb` (7/7), `npm run lint`, `npm run build`: passed.
- The private WebP in the production output was byte-identical to the input.
- Headless Chromium, 390×844 mobile viewport, software WebGL, mocked Live
  transport: synthetic PCM went through the existing application decoder,
  playback queue and output analyser. Two speaking frames changed 15,698
  interior pixels (RGB difference >12); no measured rim pixels differed.
  The idle interior and rim returned to identical pixels after playback.
- Silence, reduced motion, context loss, disabled WebGL and missing image
  cases passed. The original no-reference browser regression test passed,
  including keyboard/proxy, thinking, playback, interruption, cancel/reconnect,
  permission diagnosis and CSS fallback.
- The actual diffuse flow on a physical Android WebView, device FPS and
  real Gemini/microphone session remain device acceptance checks.

Run the regular tests from the checkout. To repeat the optional reference
browser smoke test, install the private image in `public/`, build, and run
`npm run preview -- --host 127.0.0.1 --port 4173`. In a temporary desktop
Linux x64 directory, copy `tests/reference-flow.browser.mjs`, install
`@sparticuz/chromium`, `puppeteer-core` and `pngjs`, and run the copied
script with Node. This does not change ORBIT dependencies or connect to
Gemini. For the original no-reference smoke test, use a build with the
private image absent. Never commit the private source image.

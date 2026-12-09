# ORBIT Android

Native Android WebView shell for the existing ORBIT Vite application.

## Current scope

- Loads the production web application from the local Termux backend at
  `http://127.0.0.1:3100/`.
- Keeps the existing Express API and `/api/live-ws` WebSocket relay as the
  same origin used by the web client.
- Restricts WebView navigation to the exact local host and port.
- Keeps cleartext HTTP disabled by default and permits it only for the
  loopback address used by this local backend.
- Bridges WebView audio-capture permission requests to Android's runtime
  `RECORD_AUDIO` permission. Only audio capture from the trusted local origin
  is granted.
- Shows a native retry screen when the local backend cannot be reached.

## Run the local backend

From Termux:

```sh
cd ~/Orbit
npm run build
PORT=3100 NODE_ENV=production node dist/server.cjs
```

Keep that Termux process running, then open the ORBIT Android app. If the app
was opened before the server started, tap **RETRY CONNECTION**.

The server reads `GEMINI_API_KEY` or `API_KEY` from its environment. Do not
place API keys in Android source files, the APK, or the web bundle. Gemini Live
still requires internet access and a server-side API key.

Run `npm run build` again after changing the Vite web application before
starting the production server.

## Current limitations

- The backend is a separate Termux process; the Android app does not start or
  package Node.js.
- This stage does not implement offline wake-word detection, Sherpa-ONNX,
  background microphone operation, or an Android foreground service.
- Microphone access is for the foreground WebView conversation flow only.
- A successful WebSocket handshake does not by itself verify a full Gemini
  Live audio session.

## Build

The repository GitHub Actions workflow builds the debug APK. It can be
dispatched against this branch from the Actions tab. The local Termux setup
does not currently include Gradle.

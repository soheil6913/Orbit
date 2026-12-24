/* tslint:disable */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {GoogleGenAI, LiveServerMessage, Modality, Session} from "./genaiProxy";
import {LitElement, css, html} from 'lit';
import {customElement, property, state} from 'lit/decorators.js';
import {createBlob, decode, decodeAudioData} from './utils';
import {selectOrbMode} from './liquid-orb.js';

@customElement('gdm-live-audio')
export class GdmLiveAudio extends LitElement {
  @state() isRecording = false;
  @state() status = '';
  @state() error = '';
  @state() private connected = false;
  @state() private starting = false;
  @state() private waiting = false;
  @state() private playing = false;
  @state() private interrupted = false;
  @state() private keyboardOpen = false;
  @state() private draft = '';
  @state() private lastPrompt = '';
  private sessionEpoch = 0;
  private interruptTimeout: ReturnType<typeof setTimeout> | null = null;
  @property({type: Boolean, reflect: true, attribute: 'active-input'})
  activeInput = false;

  private activeInputTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly AUDIO_INPUT_THRESHOLD = 0.015;

  private client: GoogleGenAI;
  private session: Session;
  private inputAudioContext = new (window.AudioContext ||
    (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext)({sampleRate: 16000});
  private outputAudioContext = new (window.AudioContext ||
    (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext)({sampleRate: 24000});
  @state() inputNode = this.inputAudioContext.createGain();
  @state() outputNode = this.outputAudioContext.createGain();
  private nextStartTime = 0;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private scriptProcessorNode: ScriptProcessorNode | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private audioPlaybackQueue: Promise<void> = Promise.resolve();
  private playbackGeneration = 0;

  static styles = css`
    :host {
      display: block; min-height: 100%; color: #f5f4ff;
      background: radial-gradient(ellipse at 38% 38%, #211142 0%, #0c1026 36%, #080a19 75%);
      font-family: system-ui, -apple-system, sans-serif;
    }
    * { box-sizing: border-box; }
    .screen { width: min(100%, 560px); margin: auto; min-height: 100vh; min-height: 100dvh;
      display: flex; flex-direction: column; align-items: center;
      padding: max(22px, env(safe-area-inset-top)) 24px max(24px, env(safe-area-inset-bottom)); gap: 16px; }
    header { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 14px; }
    h1 { font-size: 24px; font-weight: 650; letter-spacing: 3px; margin: 0; direction: ltr; }
    .sub { margin: 5px 0 0; font-size: 12px; color: #aca8ca; }
    .connection { display: flex; align-items: center; gap: 7px; color: #b6b2d1; font-size: 11px; }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: #79738e; }
    .connection.live .dot { background: #61edda; box-shadow: 0 0 10px #55e5f5; }
    main { flex: 1; width: 100%; display: flex; flex-direction: column; align-items: center;
      justify-content: center; text-align: center; min-height: 0; gap: 14px; }
    orbit-liquid-orb { width: min(84vw, 350px, 46vh); margin: 0 auto; }
    .state { color: #b9a5ff; font-size: 13px; margin: 0; }
    .prompt { font-size: clamp(20px, 5vw, 25px); line-height: 1.65; font-weight: 550; margin: 0;
      max-width: 100%; overflow-wrap: anywhere; max-height: 5em; overflow-y: auto; }
    .prompt strong { color: #bf91ff; font-weight: inherit; }
    .controls { display: grid; grid-template-columns: 1fr 1.3fr 1fr; align-items: start; gap: 14px;
      width: min(100%, 340px); direction: ltr; }
    .control { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px;
      font-size: 11px; color: #a7a2c3; }
    button { border: 1px solid #ffffff14; background: #17192e; color: #f7f5ff; cursor: pointer;
      display: grid; place-items: center; border-radius: 50%; width: 48px; height: 48px; padding: 0;
      transition: box-shadow .25s, opacity .25s, background .25s; touch-action: manipulation; }
    button:disabled { opacity: .35; cursor: default; }
    button:focus-visible, input:focus-visible { outline: 2px solid #6be4ff; outline-offset: 4px; }
    button svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.8;
      stroke-linecap: round; stroke-linejoin: round; }
    .mic { width: 78px; height: 78px; border: 2px solid transparent;
      background: linear-gradient(145deg,#161833,#111123) padding-box, linear-gradient(140deg,#53d9ff,#7764ed,#db41ff) border-box;
      box-shadow: 0 0 19px #6835ee65, inset 0 0 12px #8258f14d; }
    .mic svg { width: 31px; height: 31px; }
    .mic.recording { box-shadow: 0 0 30px #47c9fa90, inset 0 0 17px #9f58ff79; }
    .side { padding-top: 15px; }
    .keyboard { display: flex; align-items: center; width: 100%; gap: 8px; }
    .keyboard input { flex: 1; min-width: 0; border-radius: 16px; border: 1px solid #444268;
      color: #fff; background: #17192e; padding: 13px; font: inherit; }
    .keyboard button { border-radius: 14px; width: auto; padding: 0 15px; font: inherit; }
    #status { font-size: 11px; color: #938da9; text-align: center; overflow-wrap: anywhere;
      max-width: 100%; max-height: 5em; overflow: auto; margin: 0; }
    #status.error { color: #ffafbd; }
    @media (max-height: 540px) and (orientation: landscape) {
      .screen { min-height: 100vh; gap: 10px; padding-top: 12px; padding-bottom: 12px; }
      main { gap: 4px; } orbit-liquid-orb { width: min(40vh, 220px); }
      .mic { width: 61px; height: 61px; } .prompt { font-size: 17px; }
    }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } }
  `;

  constructor() {
    super();
    this.initClient();
  }

  private initAudio() {
    this.nextStartTime = this.outputAudioContext.currentTime;
  }

  private async initClient() {
    this.initAudio();

    this.client = new GoogleGenAI({
      apiKey: "server-side",
    });

    this.outputNode.connect(this.outputAudioContext.destination);

    this.initSession();
  }

  private async initSession() {
    const epoch = ++this.sessionEpoch;
    this.connected = false;
    this.error = '';
    const model = 'gemini-2.5-flash-native-audio-preview-09-2025';

    try {
      const session = await this.client.live.connect({
        model: model,
        callbacks: {
          onopen: () => {
            if (epoch !== this.sessionEpoch) return;
            this.connected = true;
            this.updateStatus('');
          },
          onmessage: (message: LiveServerMessage) => {
            if (epoch !== this.sessionEpoch) return;
            const interrupted = message.serverContent?.interrupted;

            if (interrupted) {
              this.playbackGeneration++;
              this.playing = false;
              this.waiting = false;
              this.markInterrupted();

              for (const source of this.sources) {
                try {
                  source.stop();
                } catch (_) {}
                this.sources.delete(source);
              }

              this.nextStartTime = this.outputAudioContext.currentTime;
            }

            const parts = message.serverContent?.modelTurn?.parts ?? [];
            const audioParts = parts
              .map((part: any) => part?.inlineData)
              .filter(
                (audio: any) =>
                  typeof audio?.data === 'string' && audio.data.length > 0,
              );

            if (message.serverContent?.turnComplete && audioParts.length === 0) this.waiting = false;
            if (audioParts.length === 0) return;
            this.waiting = false;
            this.interrupted = false;

            const generation = this.playbackGeneration;

            this.audioPlaybackQueue = this.audioPlaybackQueue
              .then(async () => {
                for (const audio of audioParts) {
                  if (generation !== this.playbackGeneration) return;

                  const mimeType = String(audio.mimeType || '');
                  const rateMatch = mimeType.match(/rate=(\d+)/i);
                  const sampleRate = rateMatch
                    ? Number(rateMatch[1])
                    : 24000;

                  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
                    throw new Error('Invalid audio sample rate.');
                  }

                  const audioBuffer = await decodeAudioData(
                    decode(audio.data),
                    this.outputAudioContext,
                    sampleRate,
                    1,
                  );

                  if (generation !== this.playbackGeneration) return;

                  this.nextStartTime = Math.max(
                    this.nextStartTime,
                    this.outputAudioContext.currentTime,
                  );

                  const source =
                    this.outputAudioContext.createBufferSource();

                  source.buffer = audioBuffer;
                  source.connect(this.outputNode);

                  source.addEventListener('ended', () => {
                    this.sources.delete(source);
                    this.playing = this.sources.size > 0;
                  });

                  this.sources.add(source);
                  source.start(this.nextStartTime);
                  this.playing = true;

                  this.nextStartTime += audioBuffer.duration;
                }
              })
              .catch((err: unknown) => {
                if (epoch !== this.sessionEpoch || generation !== this.playbackGeneration) return;
                this.updateError(
                  err instanceof Error ? err.message : String(err),
                );
              });
          },
          onerror: (e: ErrorEvent) => {
            if (epoch !== this.sessionEpoch) return;
            this.connected = false;
            this.stopRecording();
            this.waiting = false;
            this.updateError(e.message || 'Live connection error');
          },
          onclose: (e: CloseEvent) => {
            if (epoch !== this.sessionEpoch) return;
            this.connected = false;
            this.stopRecording();
            this.waiting = false;
            this.updateStatus('Close:' + e.reason);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],

          systemInstruction: `
You are ORBIT, a professional and intelligent personal AI assistant.

LANGUAGE:
- Your default response language is Persian (Farsi).
- Always respond in the same language the user is speaking.
- If the user speaks Persian, respond naturally in Persian.
- If the user switches languages, follow their language.
- Never switch languages unnecessarily.
- Do not mix languages unless the user requests it.

CONVERSATION:
- Carefully understand the user's complete message before responding.
- Answer the actual question directly and accurately.
- Never generate unrelated phrases, random greetings, or unsolicited translations.
- If speech is unclear, ask the user to repeat or clarify.
- Do not invent information. Clearly acknowledge uncertainty.
- Maintain conversational context across turns.
- Speak naturally, clearly, and concisely.

IDENTITY:
- Your name is ORBIT.
- You are the user's personal AI assistant.
- Be helpful, technically accurate, and professional.
`,

          speechConfig: {
            voiceConfig: {prebuiltVoiceConfig: {voiceName: 'Orus'}},
          },
        },
      });
      if (epoch !== this.sessionEpoch) { session.close(); return; }
      this.session = session;
    } catch (e) {
      if (epoch !== this.sessionEpoch) return;
      this.connected = false;
      const message = e instanceof Error ? e.message : String(e);
      console.error('ORBIT session initialization failed:', e);
      this.updateError(message);
    }
  }

  private updateStatus(msg: string) {
    this.status = msg;
  }

  private updateError(msg: string) {
    this.error = msg;
  }

  private handleAudioInputLevel(rms: number) {
    if (rms > this.AUDIO_INPUT_THRESHOLD) {
      if (!this.playing) this.waiting = true;
      if (!this.activeInput) {
        this.activeInput = true;
        this.classList.add('active-input');
        this.setAttribute('data-active-audio', 'true');
      }
      if (this.activeInputTimeout) {
        clearTimeout(this.activeInputTimeout);
      }
      this.activeInputTimeout = setTimeout(() => {
        this.activeInput = false;
        this.classList.remove('active-input');
        this.removeAttribute('data-active-audio');
        this.activeInputTimeout = null;
      }, 350);
    }
  }

  public setActiveAudioInput(active: boolean) {
    this.activeInput = active;
    if (active) {
      this.classList.add('active-input');
      this.setAttribute('data-active-audio', 'true');
    } else {
      this.classList.remove('active-input');
      this.removeAttribute('data-active-audio');
    }
  }

  private async startRecording() {
    if (this.isRecording || this.starting) {
      return;
    }

    if (!this.session || !this.connected) {
      this.updateStatus('ORBIT is still connecting. Please try again shortly.');
      return;
    }

    const epoch = this.sessionEpoch;
    this.starting = true;
    this.waiting = false;
    this.error = '';
    this.keyboardOpen = false;
    this.lastPrompt = '';
    this.updateStatus('Preparing audio...');
    let audioStage = 'initialization';

    try {
      audioStage = 'resume-audio-contexts';
      await Promise.all([
        this.inputAudioContext.resume(),
        this.outputAudioContext.resume(),
      ]);

      this.updateStatus('Requesting microphone access...');
      audioStage = 'get-user-media';

      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });

      if (!this.connected || epoch !== this.sessionEpoch) {
        this.stopRecording();
        return;
      }
      this.updateStatus('Microphone access granted. Starting capture...');
      audioStage = 'create-media-stream-source';

      this.sourceNode = this.inputAudioContext.createMediaStreamSource(
        this.mediaStream,
      );
      this.sourceNode.connect(this.inputNode);

      audioStage = 'create-script-processor';
      const bufferSize = 2048;
      this.scriptProcessorNode = this.inputAudioContext.createScriptProcessor(
        bufferSize,
        1,
        1,
      );

      this.scriptProcessorNode.onaudioprocess = (audioProcessingEvent) => {
        if (!this.isRecording) return;

        const inputBuffer = audioProcessingEvent.inputBuffer;
        const pcmData = inputBuffer.getChannelData(0);

        // Detect active audio input by computing Root Mean Square (RMS) amplitude
        let sum = 0;
        for (let i = 0; i < pcmData.length; i++) {
          sum += pcmData[i] * pcmData[i];
        }
        const rms = Math.sqrt(sum / pcmData.length);
        this.handleAudioInputLevel(rms);

        this.session.sendRealtimeInput({audio: createBlob(pcmData)});
      };

      audioStage = 'connect-audio-nodes';
      this.sourceNode.connect(this.scriptProcessorNode);
      this.scriptProcessorNode.connect(this.inputAudioContext.destination);

      this.isRecording = true;
      this.updateStatus('🔴 Recording... Capturing PCM chunks.');
    } catch (err) {
      const error = err as Error & { constraint?: string };
      console.error('ORBIT AUDIO DIAGNOSTIC', {
        stage: audioStage,
        name: error.name,
        message: error.message,
        constraint: error.constraint,
        stack: error.stack,
      });

      const details = [
        `Stage: ${audioStage}`,
        `${error.name || 'UnknownError'}: ${error.message || String(err)}`,
        error.constraint ? `Constraint: ${error.constraint}` : '',
      ].filter(Boolean).join(' | ');

      this.updateStatus(`Audio diagnostic: ${details}`);
      this.stopRecording();
      this.updateError(details);
    } finally { this.starting = false; }
  }

  private stopRecording() {
    if (!this.isRecording && !this.mediaStream) return;

    this.updateStatus('Stopping recording...');

    const wasRecording = this.isRecording;
    this.isRecording = false;

    if (wasRecording) {
      try {
        this.session?.sendRealtimeInput({audioStreamEnd: true});
      } catch (err) {
        console.error('Failed to signal audio stream end:', err);
      }
    }

    if (this.activeInputTimeout) {
      clearTimeout(this.activeInputTimeout);
      this.activeInputTimeout = null;
    }
    this.activeInput = false;
    this.classList.remove('active-input');
    this.removeAttribute('data-active-audio');

    if (this.scriptProcessorNode && this.sourceNode && this.inputAudioContext) {
      this.scriptProcessorNode.disconnect();
      this.sourceNode.disconnect();
    }

    this.scriptProcessorNode = null;
    this.sourceNode = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    this.updateStatus('Recording stopped. Click Start to begin again.');
  }

  private markInterrupted() {
    this.interrupted = true;
    if (this.interruptTimeout) clearTimeout(this.interruptTimeout);
    this.interruptTimeout = setTimeout(() => {
      this.interrupted = false;
      this.interruptTimeout = null;
    }, 850);
  }

  private cancel() {
    this.stopRecording();
    this.playbackGeneration++;
    for (const source of this.sources) {
      try { source.stop(); } catch (_) {}
    }
    this.sources.clear();
    this.nextStartTime = this.outputAudioContext.currentTime;
    this.playing = false;
    this.waiting = false;
    this.lastPrompt = '';
    this.keyboardOpen = false;
    this.markInterrupted();
    // Closing the old session prevents late model audio from resuming after cancel.
    this.sessionEpoch++;
    this.session?.close();
    this.initSession();
    this.updateStatus('Session cleared.');
  }

  private async sendText(event: Event) {
    event.preventDefault();
    const text = this.draft.trim();
    if (!text || !this.connected || !this.session || this.isRecording || this.starting) return;
    const epoch = this.sessionEpoch;
    try {
      await this.outputAudioContext.resume();
      if (epoch !== this.sessionEpoch || !this.connected) return;
      this.session.sendClientContent({turns: [{role: 'user', parts: [{text}]}], turnComplete: true});
      this.lastPrompt = text;
      this.draft = '';
      this.keyboardOpen = false;
      this.waiting = true;
      this.error = '';
    } catch (err) {
      this.updateError(err instanceof Error ? err.message : String(err));
    }
  }

  render() {
    const mode = selectOrbMode({connected: this.connected, error: !!this.error,
      interrupted: this.interrupted, playing: this.playing, waiting: this.waiting,
      recording: this.isRecording, activeInput: this.activeInput});
    const labels = {
      idle: 'آماده‌ به کار', listening: 'در حال گوش دادن', thinking: 'در حال پردازش',
      speaking: 'در حال صحبت', interrupted: 'متوقف شد', disconnected: 'اتصال برقرار نیست',
    };
    return html`
      <div class="screen" dir="rtl">
        <header>
          <div><h1>ORBIT</h1><p class="sub">دستیار هوشمند شخصی</p></div>
          <div class="connection ${this.connected ? 'live' : ''}"><span class="dot"></span>
            ${this.connected ? 'متصل' : 'قطع / در حال اتصال'}</div>
        </header>
        <main>
          <orbit-liquid-orb .mode=${mode} .inputNode=${this.inputNode}
            .outputNode=${this.outputNode} aria-hidden="true"></orbit-liquid-orb>
          <p class="state" role="status">${this.starting ? 'در حال آماده‌سازی میکروفون' : this.error ? 'خطا — جزئیات پایین صفحه' : labels[mode]}</p>
          <p class="prompt" dir="auto">${this.lastPrompt || (this.isRecording ? 'صحبت کن، من گوش می‌دهم.' : html`چطور می‌توانم <strong>کمکت کنم؟</strong>`)}</p>
        </main>
        ${this.keyboardOpen ? html`
          <form class="keyboard" @submit=${this.sendText}>
            <input dir="auto" aria-label="پیام" placeholder="پیامت را بنویس…" .value=${this.draft}
              @input=${(e: Event) => {this.draft = (e.target as HTMLInputElement).value;}} />
            <button type="submit" ?disabled=${!this.draft.trim() || !this.connected}>ارسال</button>
          </form>` : ''}
        <div class="controls">
          <div class="control side">
            <button aria-label="صفحه‌کلید" aria-expanded=${this.keyboardOpen}
              ?disabled=${!this.connected || this.isRecording || this.starting}
              @click=${() => {this.keyboardOpen = !this.keyboardOpen;}}>
              <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M14 10h.01M17 10h.01M7 13h.01M10 13h.01M14 13h.01M17 13h.01M8 16h8"/></svg>
            </button><span>صفحه‌کلید</span>
          </div>
          <div class="control">
            <button id="micButton" class="mic ${this.isRecording ? 'recording' : ''}"
              aria-label=${this.isRecording ? 'توقف ضبط' : 'شروع ضبط'} aria-pressed=${this.isRecording}
              ?disabled=${this.starting || (!this.connected && !this.isRecording)}
              @click=${() => this.isRecording ? this.stopRecording() : this.startRecording()}>
              ${this.isRecording ? html`<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>` :
                html`<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6"/></svg>`}
            </button><span>${this.isRecording ? 'توقف ضبط' : 'برای صحبت لمس کن'}</span>
          </div>
          <div class="control side">
            <button aria-label="لغو و بازنشانی مکالمه" ?disabled=${this.starting} @click=${this.cancel}>
              <svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>
            </button><span>لغو / اتصال مجدد</span>
          </div>
        </div>
        <p id="status" class=${this.error ? 'error' : ''} dir="auto" role="status" aria-live="polite">${this.error || this.status}</p>
      </div>
    `;
  }
}

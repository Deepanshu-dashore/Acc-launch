"use client";

import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

type Phase = "idle" | "countdown" | "opening" | "launched";

interface GrandOpeningProps {
  /** Number of seconds for the countdown before curtains part (default: 5). */
  countdownSeconds?: number;
  /** Play countdown chimes, confetti pop sounds, opening chord, and applause via Web Audio API (default: true). */
  enableSound?: boolean;
  /** Fire celebratory gold & emerald confetti cannons when curtains open (default: true). */
  enableConfetti?: boolean;
  /** Accessible label for the full-screen launch trigger. */
  title?: string;
  /** Duration of the curtain-parting animation in seconds (default: 2.4). */
  curtainDuration?: number;
  /** Final reveal content (displayed cleanly with zero buttons or overlays). */
  children: React.ReactNode;
}

const CONFETTI_COLORS = ["#f5d061", "#d4af37", "#22c55e", "#15803d", "#ffffff", "#fbbf24"];
const CURTAIN_EASE: [number, number, number, number] = [0.76, 0, 0.24, 1];

export function GrandOpening({
  countdownSeconds = 5,
  enableSound = true,
  enableConfetti = true,
  title = "App Launch",
  curtainDuration = 2.4,
  children,
}: GrandOpeningProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [count, setCount] = useState<number>(countdownSeconds);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const reverbSendRef = useRef<ConvolverNode | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const ensureAudioContext = useCallback(() => {
    if (!enableSound || typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!audioCtxRef.current) {
      const ctx = new AudioCtx();

      // Master bus with gentle limiter so audio is loud and clear without clipping.
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-10, ctx.currentTime);
      compressor.knee.setValueAtTime(16, ctx.currentTime);
      compressor.ratio.setValueAtTime(3, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.16, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(1.0, ctx.currentTime);
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // Subtle stereo auditorium reverb impulse response for warmth and depth.
      const irLength = Math.floor(ctx.sampleRate * 1.9);
      const irBuffer = ctx.createBuffer(2, irLength, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const channel = irBuffer.getChannelData(ch);
        for (let i = 0; i < irLength; i++) {
          const decay = Math.pow(1 - i / irLength, 2.8);
          channel[i] = (Math.random() * 2 - 1) * decay;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = irBuffer;

      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = "lowpass";
      reverbFilter.frequency.setValueAtTime(3200, ctx.currentTime);

      const reverbGain = ctx.createGain();
      reverbGain.gain.setValueAtTime(0.32, ctx.currentTime);

      convolver.connect(reverbFilter);
      reverbFilter.connect(reverbGain);
      reverbGain.connect(masterGain);

      audioCtxRef.current = ctx;
      masterGainRef.current = masterGain;
      reverbSendRef.current = convolver;
    }

    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, [enableSound]);

  // Helper to route any voice to the master bus + subtle room reverb.
  const routeToStage = useCallback((node: AudioNode, ctx: AudioContext, wetAmount = 0.25) => {
    const master = masterGainRef.current ?? ctx.destination;
    node.connect(master);

    if (reverbSendRef.current && wetAmount > 0) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(wetAmount, ctx.currentTime);
      node.connect(send);
      send.connect(reverbSendRef.current);
    }
  }, []);

  // Shared white-noise buffer reused for crisp pop and applause synthesis.
  const getNoiseBuffer = useCallback((ctx: AudioContext) => {
    if (!noiseBufferRef.current) {
      const length = ctx.sampleRate * 1.5;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      noiseBufferRef.current = buffer;
    }
    return noiseBufferRef.current;
  }, []);

  // Punchy confetti-cannon pop (warm air thump + crisp filtered pop routed through hall reverb).
  const playConfettiPop = useCallback(
    (panValue = 0, intensity = 1) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const voiceBus = ctx.createGain();
      voiceBus.gain.setValueAtTime(1, now);

      if (typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(panValue, now);
        voiceBus.connect(panner);
        routeToStage(panner, ctx, 0.35);
      } else {
        routeToStage(voiceBus, ctx, 0.35);
      }

      // Warm air-cannon punch.
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(185 + Math.random() * 25, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.11);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.42 * intensity, now + 0.006);
      oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

      osc.connect(oscGain);
      oscGain.connect(voiceBus);
      osc.start(now);
      osc.stop(now + 0.18);

      // Clean paper/confetti snap (warm bandpass so it doesn't sound like harsh static).
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1350 + Math.random() * 450, now);
      filter.Q.setValueAtTime(0.95, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.28 * intensity, now + 0.004);
      noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(voiceBus);
      noise.start(now, Math.random() * 0.6, 0.15);
      noise.stop(now + 0.16);
    },
    [ensureAudioContext, getNoiseBuffer, routeToStage],
  );

  // Realistic auditorium applause: warm overlapping stereo hand-claps with hall ambience.
  const playApplause = useCallback(
    (durationSeconds = 4.6) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const noiseBuffer = getNoiseBuffer(ctx);
      const startTime = ctx.currentTime;
      const applauseBus = ctx.createGain();
      applauseBus.gain.setValueAtTime(1, startTime);

      // Warm hall EQ so applause sounds natural and full, never harsh or papery.
      const toneLp = ctx.createBiquadFilter();
      toneLp.type = "lowpass";
      toneLp.frequency.setValueAtTime(3600, startTime);
      toneLp.Q.setValueAtTime(0.6, startTime);

      const toneHp = ctx.createBiquadFilter();
      toneHp.type = "highpass";
      toneHp.frequency.setValueAtTime(320, startTime);

      applauseBus.connect(toneHp);
      toneHp.connect(toneLp);
      routeToStage(toneLp, ctx, 0.42);

      // Subtle warm crowd ambience bed.
      const bed = ctx.createBufferSource();
      bed.buffer = noiseBuffer;
      bed.loop = true;

      const bedFilter = ctx.createBiquadFilter();
      bedFilter.type = "bandpass";
      bedFilter.frequency.setValueAtTime(1050, startTime);
      bedFilter.Q.setValueAtTime(0.6, startTime);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.0001, startTime);
      bedGain.gain.linearRampToValueAtTime(0.075, startTime + 0.65);
      bedGain.gain.setValueAtTime(0.07, startTime + durationSeconds * 0.56);
      bedGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

      bed.connect(bedFilter);
      bedFilter.connect(bedGain);
      bedGain.connect(applauseBus);
      bed.start(startTime);
      bed.stop(startTime + durationSeconds + 0.06);

      // Distinct stereo hand-claps with slight natural timing variation.
      const clapCount = 110;
      for (let i = 0; i < clapCount; i++) {
        const progress = i / clapCount;
        const offset = progress * durationSeconds * 0.92 + Math.random() * 0.24;
        const t = startTime + offset;

        const envelope =
          progress < 0.16
            ? progress / 0.16
            : progress > 0.62
              ? Math.max(0, 1 - (progress - 0.62) / 0.38)
              : 1;

        const clap = ctx.createBufferSource();
        clap.buffer = noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(820 + Math.random() * 1950, t);
        filter.Q.setValueAtTime(1.9 + Math.random() * 2.4, t);

        const gain = ctx.createGain();
        const peak = (0.075 + Math.random() * 0.11) * envelope;
        const decay = 0.042 + Math.random() * 0.06;

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peak, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

        clap.connect(filter);
        filter.connect(gain);

        if (typeof ctx.createStereoPanner === "function") {
          const pan = ctx.createStereoPanner();
          pan.pan.setValueAtTime(Math.random() * 1.8 - 0.9, t);
          gain.connect(pan);
          pan.connect(applauseBus);
        } else {
          gain.connect(applauseBus);
        }

        clap.start(t, Math.random() * 1.0, decay + 0.02);
        clap.stop(t + decay + 0.025);
      }
    },
    [ensureAudioContext, getNoiseBuffer, routeToStage],
  );

  // Soft velvet curtain whoosh sweeping outward as both drapes glide open.
  const playCurtainWhoosh = useCallback(
    (duration = 2.0) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(760, now + duration * 0.42);
      filter.frequency.exponentialRampToValueAtTime(190, now + duration);
      filter.Q.setValueAtTime(0.85, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + duration * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      routeToStage(gain, ctx, 0.35);

      noise.start(now, Math.random() * 0.5, duration + 0.08);
      noise.stop(now + duration + 0.1);
    },
    [ensureAudioContext, getNoiseBuffer, routeToStage],
  );

  // Subtle ceremonial timpani swell over the final beat leading into the curtain opening.
  const playRollSwell = useCallback(
    (duration = 0.95) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const strokes = 10;
      for (let i = 0; i < strokes; i++) {
        const progress = i / (strokes - 1);
        const t = now + progress * duration;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(125 + progress * 25, t);
        osc.frequency.exponentialRampToValueAtTime(62, t + 0.12);

        const peak = 0.07 + progress * 0.2;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(peak, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);

        osc.connect(gain);
        routeToStage(gain, ctx, 0.3);
        osc.start(t);
        osc.stop(t + 0.16);
      }
    },
    [ensureAudioContext, routeToStage],
  );

  // Cohesive ceremonial countdown beat: single crisp soft "tik" + warm stage timpani + rising bell.
  const playTick = useCallback(
    (step: number) => {
      if (!enableSound) return;

      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const isFinalBeat = step <= 1;

      const voiceBus = ctx.createGain();
      voiceBus.gain.setValueAtTime(1, now);
      routeToStage(voiceBus, ctx, isFinalBeat ? 0.45 : 0.32);

      // 1) Single clean woody "tik" transient (no double robotic off-beat noise).
      const tik = ctx.createBufferSource();
      tik.buffer = getNoiseBuffer(ctx);
      const tikFilter = ctx.createBiquadFilter();
      tikFilter.type = "bandpass";
      tikFilter.frequency.setValueAtTime(isFinalBeat ? 2600 : 2100, now);
      tikFilter.Q.setValueAtTime(3.6, now);

      const tikGain = ctx.createGain();
      tikGain.gain.setValueAtTime(0.001, now);
      tikGain.gain.linearRampToValueAtTime(isFinalBeat ? 0.32 : 0.24, now + 0.002);
      tikGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.036);

      tik.connect(tikFilter);
      tikFilter.connect(tikGain);
      tikGain.connect(voiceBus);
      tik.start(now, Math.random() * 0.4, 0.04);
      tik.stop(now + 0.045);

      // 2) Warm stage drum pulse (audible on both laptop & PA speakers).
      const drum = ctx.createOscillator();
      const drumFilter = ctx.createBiquadFilter();
      const drumGain = ctx.createGain();

      drum.type = "triangle";
      drum.frequency.setValueAtTime(isFinalBeat ? 195 : 155, now);
      drum.frequency.exponentialRampToValueAtTime(isFinalBeat ? 76 : 62, now + 0.34);

      drumFilter.type = "lowpass";
      drumFilter.frequency.setValueAtTime(720, now);

      drumGain.gain.setValueAtTime(0.001, now);
      drumGain.gain.linearRampToValueAtTime(isFinalBeat ? 0.4 : 0.3, now + 0.012);
      drumGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.46);

      drum.connect(drumFilter);
      drumFilter.connect(drumGain);
      drumGain.connect(voiceBus);
      drum.start(now);
      drum.stop(now + 0.5);

      // 3) Subtle rising harmonic bell building anticipation into the reveal chord.
      const bellFreqs: Record<number, number> = {
        5: 261.63, // C4
        4: 293.66, // D4
        3: 329.63, // E4
        2: 392.0, // G4
        1: 523.25, // C5
      };
      const freq = bellFreqs[step] ?? 329.63;

      const bell = ctx.createOscillator();
      const bellGain = ctx.createGain();
      bell.type = "sine";
      bell.frequency.setValueAtTime(freq, now);

      bellGain.gain.setValueAtTime(0.0005, now);
      bellGain.gain.linearRampToValueAtTime(isFinalBeat ? 0.16 : 0.1, now + 0.01);
      bellGain.gain.exponentialRampToValueAtTime(0.0005, now + (isFinalBeat ? 0.78 : 0.52));

      bell.connect(bellGain);
      bellGain.connect(voiceBus);
      bell.start(now);
      bell.stop(now + 0.85);

      // Build into the reveal on the final second.
      if (step === 1) {
        playRollSwell(0.88);
      }
    },
    [enableSound, ensureAudioContext, getNoiseBuffer, routeToStage, playRollSwell],
  );

  // Lush orchestral-style warm pad swell opening up as the stage curtains part.
  const playFanfare = useCallback(() => {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const swellBus = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.9);
    filter.frequency.exponentialRampToValueAtTime(950, now + 3.1);
    filter.Q.setValueAtTime(0.7, now);

    swellBus.connect(filter);
    routeToStage(filter, ctx, 0.6);

    // Rich Cmaj9 chord with gentle stereo detuned chorusing.
    const chord = [130.81, 196.0, 261.63, 329.63, 392.0, 493.88, 587.33];
    chord.forEach((freq, idx) => {
      [-3, 3].forEach((detune) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.03;

        osc.type = idx < 2 ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(freq, start);
        osc.detune.setValueAtTime(detune, start);

        const peak = idx < 2 ? 0.035 : 0.028;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peak, start + 0.42);
        gain.gain.setValueAtTime(peak * 0.85, start + 1.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 3.2);

        osc.connect(gain);
        gain.connect(swellBus);
        osc.start(start);
        osc.stop(start + 3.3);
      });
    });
  }, [ensureAudioContext, routeToStage]);

  const fireGrandConfetti = useCallback(() => {
    if (!enableConfetti || typeof window === "undefined") return;

    // Immediate left & right stage cannons as the curtains begin to part.
    const launchCannon = (originX: number, angle: number, countVal: number) => {
      void confetti({
        particleCount: countVal,
        angle,
        spread: 62,
        startVelocity: 58,
        gravity: 0.9,
        ticks: 260,
        origin: { x: originX, y: 0.72 },
        colors: CONFETTI_COLORS,
        zIndex: 60,
      });
    };

    launchCannon(0.04, 58, 70);
    playConfettiPop(-0.75, 1.0);
    const rightPop = window.setTimeout(() => {
      playConfettiPop(0.75, 0.95);
    }, 65);
    launchCannon(0.96, 122, 70);

    // Second golden wave right as the banner reveals in the center.
    const wave2 = window.setTimeout(() => {
      playConfettiPop(0, 1.05);
      void confetti({
        particleCount: 90,
        spread: 110,
        startVelocity: 45,
        gravity: 0.85,
        ticks: 280,
        origin: { x: 0.5, y: 0.35 },
        colors: CONFETTI_COLORS,
        zIndex: 60,
      });
      launchCannon(0.1, 65, 45);
      launchCannon(0.9, 115, 45);
    }, 850);

    // Gentle celebratory shimmer rain near completion + applause swell.
    const wave3 = window.setTimeout(() => {
      playConfettiPop(0, 0.6);
      void confetti({
        particleCount: 55,
        spread: 140,
        startVelocity: 26,
        gravity: 0.7,
        ticks: 240,
        origin: { x: 0.5, y: 0.05 },
        colors: ["#f5d061", "#d4af37", "#22c55e", "#ffffff"],
        zIndex: 60,
      });
      playApplause(4.6);
    }, 1550);

    timersRef.current.push(rightPop, wave2, wave3);
  }, [enableConfetti, playConfettiPop, playApplause]);

  const startOpening = useCallback(() => {
    if (phase !== "idle") return;
    clearTimers();
    ensureAudioContext();

    if (countdownSeconds <= 0) {
      setPhase("opening");
      playCurtainWhoosh(curtainDuration * 0.85);
      playFanfare();
      fireGrandConfetti();
      const doneId = window.setTimeout(
        () => setPhase("launched"),
        curtainDuration * 1000 + 200,
      );
      timersRef.current.push(doneId);
      return;
    }

    setCount(countdownSeconds);
    setPhase("countdown");
    playTick(countdownSeconds);
  }, [
    phase,
    clearTimers,
    ensureAudioContext,
    countdownSeconds,
    playCurtainWhoosh,
    playFanfare,
    fireGrandConfetti,
    curtainDuration,
    playTick,
  ]);

  const skipToReveal = useCallback(() => {
    clearTimers();
    confetti.reset();
    setPhase("launched");
  }, [clearTimers]);

  // Step through countdown seconds cleanly.
  useEffect(() => {
    if (phase !== "countdown") return;

    const id = window.setTimeout(() => {
      if (count > 1) {
        const next = count - 1;
        setCount(next);
        playTick(next);
      } else {
        setPhase("opening");
        playCurtainWhoosh(curtainDuration * 0.85);
        playFanfare();
        fireGrandConfetti();
        const doneId = window.setTimeout(
          () => setPhase("launched"),
          curtainDuration * 1000 + 200,
        );
        timersRef.current.push(doneId);
      }
    }, 1000);

    timersRef.current.push(id);
    return () => window.clearTimeout(id);
  }, [phase, count, playTick, playCurtainWhoosh, playFanfare, fireGrandConfetti, curtainDuration]);

  // Keyboard shortcuts: Enter/Space to start on idle, Escape to skip directly to banner.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (phase === "idle" && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        startOpening();
      } else if ((phase === "countdown" || phase === "opening") && e.key === "Escape") {
        e.preventDefault();
        skipToReveal();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, startOpening, skipToReveal]);

  // Clean up timers, confetti, and audio on unmount.
  useEffect(() => {
    return () => {
      clearTimers();
      confetti.reset();
      noiseBufferRef.current = null;
      masterGainRef.current = null;
      reverbSendRef.current = null;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
      }
    };
  }, [clearTimers]);

  const curtainsOpen = phase === "opening" || phase === "launched";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      {/* Reveal banner — pre-mounted & decoded beneath curtains with zero buttons */}
      <motion.div
        initial={false}
        animate={{
          scale: phase === "idle" || phase === "countdown" ? 1.04 : 1,
          opacity: phase === "idle" ? 0.85 : 1,
        }}
        transition={{ duration: curtainDuration, ease: CURTAIN_EASE }}
        className="fixed inset-0 z-0 h-full w-full"
        aria-hidden={phase === "idle" || phase === "countdown"}
      >
        {children}
      </motion.div>

      {/* Theatrical stage curtains (completely unmounted after launch) */}
      {phase !== "launched" && (
        <div
          className={`fixed inset-0 z-40 overflow-hidden ${
            phase === "opening" ? "pointer-events-none" : ""
          }`}
        >
          {/* Left velvet curtain panel */}
          <motion.div
            initial={{ x: "0%" }}
            animate={{ x: curtainsOpen ? "-102%" : "0%" }}
            transition={{ duration: curtainDuration, ease: CURTAIN_EASE }}
            className="curtain-velvet absolute inset-y-0 left-0 w-1/2 border-r border-[#d4af37]/35 shadow-[18px_0_45px_rgba(0,0,0,0.8)]"
          >
            {/* Subtle edge tassel sheen */}
            <div className="absolute inset-y-0 right-0 w-1 bg-gradient-to-b from-[#d4af37]/20 via-[#f5d061]/60 to-[#d4af37]/20" />
          </motion.div>

          {/* Right velvet curtain panel */}
          <motion.div
            initial={{ x: "0%" }}
            animate={{ x: curtainsOpen ? "102%" : "0%" }}
            transition={{ duration: curtainDuration, ease: CURTAIN_EASE }}
            className="curtain-velvet absolute inset-y-0 right-0 w-1/2 border-l border-[#d4af37]/35 shadow-[-18px_0_45px_rgba(0,0,0,0.8)]"
          >
            <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-[#d4af37]/20 via-[#f5d061]/60 to-[#d4af37]/20" />
          </motion.div>

          {/* Top draped stage valance (slides up cleanly so university/company logos stay clear) */}
          <motion.div
            initial={{ y: "0%" }}
            animate={{ y: curtainsOpen ? "-115%" : "0%" }}
            transition={{
              duration: curtainDuration * 0.72,
              delay: curtainsOpen ? 0.12 : 0,
              ease: CURTAIN_EASE,
            }}
            className="curtain-valance absolute inset-x-0 top-0 z-20 h-14 sm:h-20"
          />

          {/* Sweeping stage spotlights over closed curtains */}
          {!curtainsOpen && (
            <>
              <motion.div
                animate={{
                  x: phase === "countdown" ? ["12%", "22%", "12%"] : ["-12%", "24%", "-12%"],
                  y: phase === "countdown" ? ["8%", "0%", "8%"] : ["14%", "-4%", "14%"],
                  opacity: phase === "countdown" ? 0.95 : 0.72,
                }}
                transition={{
                  duration: phase === "countdown" ? 2.4 : 7.5,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                className="pointer-events-none absolute -top-10 left-0 z-10 h-[95vh] w-[52vw] rounded-full bg-[radial-gradient(circle,_rgba(255,220,140,0.34)_0%,_rgba(255,95,70,0.16)_38%,_transparent_70%)] mix-blend-screen blur-xl"
              />
              <motion.div
                animate={{
                  x: phase === "countdown" ? ["-12%", "-22%", "-12%"] : ["14%", "-22%", "14%"],
                  y: phase === "countdown" ? ["8%", "0%", "8%"] : ["4%", "18%", "4%"],
                  opacity: phase === "countdown" ? 0.95 : 0.72,
                }}
                transition={{
                  duration: phase === "countdown" ? 2.4 : 8.5,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                className="pointer-events-none absolute -top-10 right-0 z-10 h-[95vh] w-[52vw] rounded-full bg-[radial-gradient(circle,_rgba(255,220,140,0.34)_0%,_rgba(255,95,70,0.16)_38%,_transparent_70%)] mix-blend-screen blur-xl"
              />
            </>
          )}

          {/* Warm golden light bloom from center seam right as curtains part */}
          {phase === "opening" && (
            <motion.div
              initial={{ opacity: 0.95, scaleX: 0.15 }}
              animate={{ opacity: 0, scaleX: 3.2 }}
              transition={{ duration: 1.05, ease: "easeOut" }}
              className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-56 -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,_rgba(255,246,196,0.95)_0%,_rgba(245,208,97,0.45)_38%,_transparent_75%)] blur-2xl"
            />
          )}

          {/* Animated golden countdown overlay */}
          <AnimatePresence mode="wait">
            {phase === "countdown" && (
              <motion.div
                key="countdown-stage"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 1.35 }}
                transition={{ duration: 0.25 }}
                className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center"
              >
                <div className="relative flex items-center justify-center">
                  {/* Expanding golden pulse ring */}
                  <motion.div
                    key={`ring-${count}`}
                    initial={{ scale: 0.55, opacity: 0.85 }}
                    animate={{ scale: 2.35, opacity: 0 }}
                    transition={{ duration: 0.95, ease: "easeOut" }}
                    className="absolute h-48 w-48 rounded-full border-2 border-[#f5d061]/80 shadow-[0_0_40px_rgba(245,208,97,0.55)] sm:h-64 sm:w-64"
                  />

                  {/* Countdown numeral */}
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={count}
                      initial={{ scale: 1.55, opacity: 0, y: 12 }}
                      animate={{ scale: 1, opacity: 1, y: 0 }}
                      exit={{ scale: 0.72, opacity: 0, y: -12 }}
                      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                      className="gold-numeral select-none text-[clamp(7rem,24vw,18rem)] font-bold leading-none tabular-nums"
                    >
                      {count}
                    </motion.span>
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Invisible full-screen click trigger during idle (zero visible buttons or text) */}
          {phase === "idle" && (
            <button
              type="button"
              onClick={startOpening}
              aria-label={`${title} — click anywhere to start countdown and open curtains`}
              className="fixed inset-0 z-50 cursor-pointer bg-transparent focus:outline-none"
            />
          )}
        </div>
      )}
    </div>
  );
}

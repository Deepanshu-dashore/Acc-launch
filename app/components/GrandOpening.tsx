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
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, [enableSound]);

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

  // Punchy confetti-cannon / party-popper burst (low thump + crisp air crack).
  const playConfettiPop = useCallback(
    (panValue = 0, intensity = 1) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const panner =
        typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(panValue, now);
        panner.connect(ctx.destination);
      }
      const out = panner ?? ctx.destination;

      // Air-pressure thump.
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210 + Math.random() * 35, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.42 * intensity, now + 0.006);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(oscGain);
      oscGain.connect(out);
      osc.start(now);
      osc.stop(now + 0.16);

      // Crisp popper snap.
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1600 + Math.random() * 700, now);
      filter.Q.setValueAtTime(0.85, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.36 * intensity, now + 0.004);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(out);
      noise.start(now, Math.random() * 0.6, 0.16);
      noise.stop(now + 0.17);
    },
    [ensureAudioContext, getNoiseBuffer],
  );

  // Layered auditorium applause: overlapping stereo hand-claps with a natural swell & fade.
  const playApplause = useCallback(
    (durationSeconds = 4.4) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const noiseBuffer = getNoiseBuffer(ctx);
      const startTime = ctx.currentTime;

      // Subtle warm room-applause bed so individual claps blend like a crowd.
      const bed = ctx.createBufferSource();
      bed.buffer = noiseBuffer;
      bed.loop = true;

      const bedFilter = ctx.createBiquadFilter();
      bedFilter.type = "bandpass";
      bedFilter.frequency.setValueAtTime(1150, startTime);
      bedFilter.Q.setValueAtTime(0.65, startTime);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.0001, startTime);
      bedGain.gain.linearRampToValueAtTime(0.09, startTime + 0.55);
      bedGain.gain.setValueAtTime(0.085, startTime + durationSeconds * 0.58);
      bedGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

      bed.connect(bedFilter);
      bedFilter.connect(bedGain);
      bedGain.connect(ctx.destination);
      bed.start(startTime);
      bed.stop(startTime + durationSeconds + 0.05);

      // Many distinct randomized hand-claps across the stereo field.
      const clapCount = 95;
      for (let i = 0; i < clapCount; i++) {
        // Skew slightly denser near the peak of the applause.
        const progress = i / clapCount;
        const offset =
          progress * durationSeconds * 0.92 + Math.random() * 0.25;
        const t = startTime + offset;

        // Crowd envelope: ramps up fast, sustains, fades smoothly.
        const envelope =
          progress < 0.14
            ? progress / 0.14
            : progress > 0.65
              ? Math.max(0, 1 - (progress - 0.65) / 0.35)
              : 1;

        const clap = ctx.createBufferSource();
        clap.buffer = noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(850 + Math.random() * 2100, t);
        filter.Q.setValueAtTime(1.8 + Math.random() * 2.8, t);

        const gain = ctx.createGain();
        const peak = (0.09 + Math.random() * 0.12) * envelope;
        const decay = 0.045 + Math.random() * 0.065;

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peak, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

        clap.connect(filter);
        filter.connect(gain);

        if (typeof ctx.createStereoPanner === "function") {
          const pan = ctx.createStereoPanner();
          pan.pan.setValueAtTime(Math.random() * 1.8 - 0.9, t);
          gain.connect(pan);
          pan.connect(ctx.destination);
        } else {
          gain.connect(ctx.destination);
        }

        clap.start(t, Math.random() * 1.0, decay + 0.02);
        clap.stop(t + decay + 0.025);
      }
    },
    [ensureAudioContext, getNoiseBuffer],
  );

  const playTick = useCallback(
    (step: number) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      // Gentle pitch lift on final countdown beats.
      const baseFreq = step <= 1 ? 523.25 : step === 2 ? 440 : 392;

      osc.type = "triangle";
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.35);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.52);
    },
    [ensureAudioContext],
  );

  const playFanfare = useCallback(() => {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Warm grand-opening major9 chord swell (C4-E4-G4-B4-D5).
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.045;

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.085, start + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 2.6);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 2.7);
    });
  }, [ensureAudioContext]);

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
  }, [phase, count, playTick, playFanfare, fireGrandConfetti, curtainDuration]);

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

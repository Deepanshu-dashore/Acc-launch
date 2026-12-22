"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Phase = "idle" | "playing" | "launched";
type CacheStatus = "checking" | "caching" | "ready" | "missing" | "unavailable";

interface LaunchVideoProps {
  /** Path or URL to the opening video. */
  videoSrc: string;
  /** Thumbnail image shown immediately before the user clicks to launch. */
  thumbnailSrc?: string;
  /** Optional start time in seconds (skips any intro slate before the curtain). */
  startTime?: number;
  /** Optional end time in seconds (stops playback cleanly before trailing black/matte frames). */
  endTime?: number;
  /** Accessible label for the full-screen launch trigger. */
  title?: string;
  /** Bump this when replacing the video at the same filename to refresh client caches. */
  cacheVersion?: string;
  /** Content displayed cleanly after the opening video finishes (no extra buttons added). */
  children: React.ReactNode;
}

const CACHE_PREFIX = "launch-video-";

export function LaunchVideo({
  videoSrc,
  thumbnailSrc,
  startTime = 0,
  endTime,
  title = "App Launch",
  cacheVersion = "v1",
  children,
}: LaunchVideoProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>("checking");
  const [isFrameSafe, setIsFrameSafe] = useState(startTime <= 0);
  const [isMuted, setIsMuted] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const pendingSeekRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Preload & persist the launch video in the browser Cache API,
  // then bind a blob URL so playback starts instantaneously with native
  // byte-range support across browsers (including Safari/iOS).
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const cacheName = `${CACHE_PREFIX}${cacheVersion}`;

    async function warmCache() {
      if (typeof window === "undefined") return;

      const assignBlobUrl = (blob: Blob) => {
        if (cancelled) return;
        if (blobUrlRef.current) {
          URL.revokeObjectURL(blobUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        blobUrlRef.current = url;

        // Only attach before playback starts so active playback is never interrupted.
        if (videoRef.current && phaseRef.current === "idle") {
          pendingSeekRef.current = startTime > 0;
          videoRef.current.src = url;
          videoRef.current.load();
        }
        setCacheStatus("ready");
      };

      const canUseCacheApi = "caches" in window;

      try {
        if (canUseCacheApi) {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((k) => k.startsWith(CACHE_PREFIX) && k !== cacheName)
              .map((k) => caches.delete(k)),
          );

          const cache = await caches.open(cacheName);
          const cached = await cache.match(videoSrc);
          if (cached && cached.status === 200) {
            const contentType = cached.headers.get("content-type") ?? "";
            if (!contentType.startsWith("text/html")) {
              const blob = await cached.blob();
              assignBlobUrl(blob);
              return;
            }
            await cache.delete(videoSrc);
          }

          if (cancelled) return;
          setCacheStatus("caching");

          const response = await fetch(videoSrc, {
            signal: controller.signal,
            cache: "force-cache",
          });

          if (!response.ok) {
            if (!cancelled) {
              setCacheStatus(response.status === 404 ? "missing" : "unavailable");
            }
            return;
          }

          const contentType = response.headers.get("content-type") ?? "";
          if (contentType.startsWith("text/html")) {
            if (!cancelled) setCacheStatus("missing");
            return;
          }

          if (response.status === 200) {
            await cache.put(videoSrc, response.clone());
          }
          const blob = await response.blob();
          assignBlobUrl(blob);
          return;
        }

        // Fallback when Cache API is unavailable (e.g. non-secure context).
        if (cancelled) return;
        setCacheStatus("caching");

        const response = await fetch(videoSrc, {
          signal: controller.signal,
          cache: "force-cache",
        });

        if (!response.ok) {
          if (!cancelled) {
            setCacheStatus(response.status === 404 ? "missing" : "unavailable");
          }
          return;
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.startsWith("text/html")) {
          if (!cancelled) setCacheStatus("missing");
          return;
        }

        const blob = await response.blob();
        assignBlobUrl(blob);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!cancelled) setCacheStatus("unavailable");
      }
    }

    void warmCache();

    return () => {
      cancelled = true;
      controller.abort();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [videoSrc, cacheVersion, startTime]);

  const enterApp = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
    }
    setPlaybackError(null);
    setPhase("launched");
  }, []);

  // Frame-accurate end cutoff (skips trailing black frames / alpha matte).
  useEffect(() => {
    if (phase !== "playing" || endTime === undefined) return;

    let rafId = 0;
    const checkEnd = () => {
      const video = videoRef.current;
      if (!video) return;

      if (startTime > 0 && video.currentTime >= startTime - 0.15) {
        setIsFrameSafe(true);
      }

      if (video.currentTime >= endTime) {
        enterApp();
        return;
      }
      rafId = requestAnimationFrame(checkEnd);
    };

    rafId = requestAnimationFrame(checkEnd);
    return () => cancelAnimationFrame(rafId);
  }, [phase, endTime, startTime, enterApp]);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (startTime > 0 && (pendingSeekRef.current || video.currentTime < startTime - 0.1)) {
      pendingSeekRef.current = false;
      video.currentTime = startTime;
      return;
    }

    setIsFrameSafe(true);
  }, [startTime]);

  const handleSeeked = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (startTime <= 0 || video.currentTime >= startTime - 0.15) {
      setIsFrameSafe(true);
    }
  }, [startTime]);

  // Must stay synchronous up to video.play() so browsers preserve the user gesture for audio.
  const startVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    setPlaybackError(null);
    setIsMuted(false);
    video.muted = false;

    if (!video.getAttribute("src")) {
      setIsFrameSafe(startTime <= 0);
      pendingSeekRef.current = startTime > 0;
      video.src = blobUrlRef.current ?? videoSrc;
      video.load();
    } else if (video.readyState >= 1) {
      if (Math.abs(video.currentTime - startTime) > 0.25) {
        video.currentTime = startTime;
      }
      setIsFrameSafe(true);
    } else if (startTime > 0) {
      setIsFrameSafe(false);
      pendingSeekRef.current = true;
    }

    setPhase("playing");

    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;

        // If browser blocked unmuted playback, retry muted so the launch still plays.
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          video.muted = true;
          setIsMuted(true);
          video.play().catch((mutedErr: unknown) => {
            if (mutedErr instanceof DOMException && mutedErr.name === "AbortError") return;
            setPlaybackError(`Could not play video from "${videoSrc}".`);
          });
          return;
        }

        setPlaybackError(`Could not play video from "${videoSrc}". Check the file path and format.`);
      });
    }
  }, [videoSrc, startTime]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
  }, []);

  // Keyboard shortcuts: Enter/Space to start on idle, Escape to skip while playing.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (phase === "idle" && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        startVideo();
      } else if (phase === "playing" && e.key === "Escape") {
        e.preventDefault();
        enterApp();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, startVideo, enterApp]);

  const showStaticThumb = Boolean(thumbnailSrc) && !thumbFailed;
  const showVideoSurface = phase === "playing" && !playbackError && isFrameSafe;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      {/* Post-launch reveal screen — pre-mounted so it's decoded & instant when the curtains open */}
      <div
        className={`fixed inset-0 h-full w-full transition-opacity duration-700 ${
          phase === "launched" ? "z-50 opacity-100" : "z-0 opacity-0"
        }`}
        aria-hidden={phase !== "launched"}
      >
        {children}
      </div>

      {/* Curtain thumbnail + opening video overlay (fades out cleanly with zero leftover buttons) */}
      <div
        className={`fixed inset-0 bg-black transition-opacity duration-700 ${
          phase === "launched" ? "pointer-events-none z-0 opacity-0" : "z-40 opacity-100"
        }`}
        aria-hidden={phase === "launched"}
      >
        {/* Subtle crimson backdrop fallback */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_60%,_#5c0a0e_0%,_#240406_45%,_#090203_100%)]" />

        {/* Video element kept mounted for instant playback & iOS gesture safety */}
        <video
          ref={videoRef}
          poster={showStaticThumb ? thumbnailSrc : undefined}
          playsInline
          preload="auto"
          onLoadedMetadata={handleLoadedMetadata}
          onSeeked={handleSeeked}
          onTimeUpdate={() => {
            const video = videoRef.current;
            if (!video) return;
            if (startTime > 0 && video.currentTime >= startTime - 0.15 && !isFrameSafe) {
              setIsFrameSafe(true);
            }
            if (phaseRef.current === "playing" && endTime !== undefined && video.currentTime >= endTime) {
              enterApp();
            }
          }}
          onEnded={enterApp}
          onError={() => {
            if (phaseRef.current === "playing") {
              setPlaybackError(
                `Could not load video from "${videoSrc}". Make sure the file exists in public/video/.`,
              );
            }
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            showVideoSurface ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Pure full-screen clickable thumbnail — no buttons, text, or badges */}
        {phase === "idle" && (
          <button
            type="button"
            onClick={startVideo}
            data-cache-status={cacheStatus}
            aria-label={`${title} — click anywhere to launch`}
            className="fixed inset-0 z-10 cursor-pointer select-none overflow-hidden bg-transparent focus:outline-none"
          >
            {showStaticThumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbnailSrc}
                alt={`${title} thumbnail`}
                fetchPriority="high"
                decoding="async"
                onError={() => setThumbFailed(true)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
          </button>
        )}

        {/* Controls hidden until hovered in top-right during playback (Escape also skips) */}
        {phase === "playing" && !playbackError && (
          <div className="fixed right-5 top-5 z-10 flex items-center gap-2 opacity-0 transition-opacity duration-200 hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute video" : "Mute video"}
              className="rounded-full border border-white/20 bg-black/55 px-4 py-2 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/80"
            >
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={enterApp}
              className="rounded-full border border-white/20 bg-black/55 px-4 py-2 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/80"
            >
              Skip
            </button>
          </div>
        )}

        {/* Friendly fallback if video fails to play */}
        {phase === "playing" && playbackError && (
          <div className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-5 bg-zinc-950/95 px-6 text-center text-white backdrop-blur-sm">
            <p className="max-w-md text-base leading-relaxed text-zinc-200">
              {playbackError}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={enterApp}
                className="rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
              >
                Continue to Launch Screen
              </button>
              <button
                type="button"
                onClick={() => setPhase("idle")}
                className="rounded-full border border-white/25 px-6 py-2.5 text-sm font-medium text-white transition hover:bg-white/10"
              >
                Back to Thumbnail
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

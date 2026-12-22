import { GrandOpening } from "./components/GrandOpening";

export default function Home() {
  return (
    <GrandOpening
      title="कृषि लागत क्लिनिक — App Launch"
      countdownSeconds={5}
      curtainDuration={2.4}
      enableSound
      enableConfetti
    >
      <main className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#eef6fb]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/video/launch-reveal-v3.jpg"
          alt="कृषि लागत क्लिनिक — ऐप लॉन्च"
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-contain"
        />
      </main>
    </GrandOpening>
  );
}

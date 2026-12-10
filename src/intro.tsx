import { useRef, useState } from 'react';

const INTRO_SEEN = 'dinner:new-year-intro-seen';

export function shouldShowIntro() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    return sessionStorage.getItem(INTRO_SEEN) !== 'yes';
  } catch {
    return true;
  }
}

export function Intro({ onComplete }: { onComplete: () => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);

  function finish() {
    try {
      sessionStorage.setItem(INTRO_SEEN, 'yes');
    } catch {
      // The intro can still be dismissed when browser storage is unavailable.
    }
    onComplete();
  }

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  }

  function toggleSound() {
    const video = player.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }

  return <main className="intro-player" aria-label="Интро игры «Новогодний Ужин»">
    <video
      ref={player}
      src="/media/new-year-intro.mp4"
      poster="/images/new-year-dinner.webp"
      aria-label="Видео «Новогодний Ужин»"
      muted={muted}
      autoPlay
      playsInline
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
      onEnded={finish}
      onError={finish}
    />
    <div className="intro-controls">
      <button className="button secondary" type="button" onClick={togglePlayback}>
        {playing ? 'Пауза' : 'Воспроизвести'}
      </button>
      <button className="button secondary" type="button" onClick={toggleSound}>
        {muted ? 'Включить звук' : 'Выключить звук'}
      </button>
      <button className="button primary" type="button" onClick={finish}>Пропустить интро</button>
    </div>
  </main>;
}

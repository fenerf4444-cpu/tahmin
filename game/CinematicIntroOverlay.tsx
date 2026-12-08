import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Volume2 } from 'lucide-react';
import { menuMusicEngine } from '../engine/AudioEngine';

interface CinematicIntroOverlayProps {
  masterVolume: number;
  onComplete: () => void;
}

export const CinematicIntroOverlay: React.FC<CinematicIntroOverlayProps> = ({
  masterVolume,
  onComplete,
}) => {
  const [exiting, setExiting] = useState(false);
  const [audioStarted, setAudioStarted] = useState(() => menuMusicEngine.isRunning());
  const doneRef = useRef(false);
  const stingerPlayedRef = useRef(false);

  const triggerExit = (withAudioUnlock: boolean) => {
    if (withAudioUnlock) {
      menuMusicEngine.setState(true, masterVolume, 'intro');
      menuMusicEngine.unlock();
      if (!stingerPlayedRef.current) {
        stingerPlayedRef.current = true;
        menuMusicEngine.playIntroStinger(masterVolume);
      }
      setAudioStarted(true);
    }
    if (doneRef.current) return;
    doneRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onComplete();
    }, 680);
  };

  useEffect(() => {
    const tAudio = window.setTimeout(() => {
      if (menuMusicEngine.isRunning() && !stingerPlayedRef.current) {
        stingerPlayedRef.current = true;
        menuMusicEngine.playIntroStinger(masterVolume);
        setAudioStarted(true);
      }
    }, 180);

    const tExit = window.setTimeout(() => {
      triggerExit(false);
    }, 2650);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        triggerExit(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(tAudio);
      window.clearTimeout(tExit);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStageInteraction = () => {
    menuMusicEngine.setState(true, masterVolume, 'intro');
    menuMusicEngine.unlock();
    if (!stingerPlayedRef.current) {
      stingerPlayedRef.current = true;
      menuMusicEngine.playIntroStinger(masterVolume);
    }
    setAudioStarted(true);
  };

  return (
    <div
      onPointerDown={handleStageInteraction}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none ${
        exiting ? 'anim-intro-exit pointer-events-none' : ''
      }`}
      style={{
        background:
          'radial-gradient(ellipse 70% 54% at 50% 45%, rgba(255, 224, 130, 0.25) 0%, rgba(110, 231, 183, 0.14) 44%, rgba(30, 64, 128, 0.96) 100%), linear-gradient(155deg, #1d3f7a 0%, #316bc0 50%, #4d91e4 100%)',
      }}
    >
      {/* Top Cinema Letterbox Bar */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-10 sm:h-14 bg-[#12254d]/90 border-b-2 border-white/20 ${
          exiting ? 'anim-cinema-top-open' : ''
        }`}
      />

      {/* Bottom Cinema Letterbox Bar */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-10 sm:h-14 bg-[#12254d]/90 border-t-2 border-white/20 ${
          exiting ? 'anim-cinema-bottom-open' : ''
        }`}
      />

      {/* Center Emblem & Track Horizon Animation */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        {/* Track Horizon Lines */}
        <div className="relative w-72 sm:w-96 flex items-center justify-center mb-5">
          <div className="anim-intro-horizon h-1 rounded-full w-full bg-gradient-to-r from-transparent via-amber-300/90 to-transparent" />
        </div>

        {/* Golden Horseshoe Crest + Galloping Thoroughbred Medallion */}
        <div className="relative overflow-hidden rounded-full p-2 anim-intro-emblem">
          <div className="relative w-32 h-32 sm:w-40 sm:h-40 rounded-full bg-gradient-to-br from-[#274b89] to-[#162c56] border-4 border-white/85 shadow-[0_20px_45px_rgba(12,26,58,0.42),inset_0_5px_12px_rgba(255,255,255,0.28)] flex items-center justify-center">
            <svg
              viewBox="0 0 160 160"
              className="w-[86%] h-[86%] drop-shadow-[0_10px_24px_rgba(245,158,11,0.4)]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="crestGold" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fef08a" />
                  <stop offset="50%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#d97706" />
                </linearGradient>
                <linearGradient id="horseBronze" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="60%" stopColor="#fef3c7" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
              </defs>

              {/* Outer Horseshoe Crest Arc */}
              <path
                d="M 42 122 C 24 102, 22 62, 42 38 C 60 16, 100 16, 118 38 C 138 62, 136 102, 118 122"
                fill="none"
                stroke="url(#crestGold)"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <path
                d="M 51 116 C 36 98, 34 65, 50 45 C 65 27, 95 27, 110 45 C 126 65, 124 98, 109 116"
                fill="none"
                stroke="rgba(253,224,71,0.45)"
                strokeWidth="1.8"
                strokeLinecap="round"
              />

              {/* Galloping Thoroughbred Silhouette */}
              <g className="anim-intro-gallop">
                <path
                  d="M 44 96 C 48 86, 61 78, 76 74 L 93 62 C 98 54, 104 48, 112 45 L 122 49 C 125 51, 124 55, 119 56 L 111 58 C 107 64, 103 71, 100 77 L 116 92 C 118 94, 115 97, 112 95 L 95 85 C 88 89, 77 91, 68 91 L 56 108 C 53 111, 49 109, 51 105 L 58 93 L 43 102 C 39 104, 37 100, 41 97 Z"
                  fill="url(#horseBronze)"
                />
                {/* Flowing Mane & Tail Accent */}
                <path
                  d="M 91 61 C 84 62, 77 65, 72 68 M 47 86 C 36 85, 29 90, 26 96"
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </g>
            </svg>

            {/* Metallic Glint Sweep */}
            <div className="pointer-events-none absolute inset-y-0 w-12 bg-gradient-to-r from-transparent via-amber-200/55 to-transparent anim-intro-glint" />
          </div>
        </div>

        <p className="mt-5 px-4 py-1.5 rounded-full bg-white/15 border border-white/30 text-xs sm:text-sm font-extrabold tracking-[0.22em] uppercase text-amber-200 anim-title-kicker shadow">
          Türkiye Pist Şampiyonası
        </p>

        <div className="mt-4 w-48 sm:w-64 h-1 rounded-full bg-gradient-to-r from-transparent via-white/40 to-transparent anim-intro-horizon" />
      </div>

      {/* Bottom Cinema Controls */}
      <div className="absolute bottom-14 sm:bottom-18 inset-x-0 px-5 sm:px-10 flex items-center justify-between gap-2 z-20">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleStageInteraction();
          }}
          className="clay-btn-cream clay-press min-h-[44px] px-4 py-2 rounded-full text-xs font-extrabold flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Volume2 className="w-4 h-4 text-amber-600" />
          <span>{audioStarted ? 'Sinematik Ses Açık' : 'Sesi Başlatmak İçin Dokunun'}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerExit(true);
          }}
          className="clay-btn-amber clay-press min-h-[44px] px-5 py-2 rounded-full text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <span>Geç</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

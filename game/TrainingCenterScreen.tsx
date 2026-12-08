import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Compass,
  Droplets,
  Flame,
  Play,
  Timer,
  Zap,
} from 'lucide-react';
import { HorseUpgradeState } from '../types/game';
import { playUiSound } from '../engine/AudioEngine';

interface TrainingCenterScreenProps {
  horseName: string;
  onGrantTrainingReward: (stat: keyof HorseUpgradeState, xp: number) => void;
  onStartTutorialRace: () => void;
  onBack: () => void;
}

type DrillId = 'sprint' | 'stamina' | 'start' | 'corner' | 'rhythm' | 'wet';

interface DrillDef {
  id: DrillId;
  title: string;
  stat: keyof HorseUpgradeState;
  statLabel: string;
  description: string;
  icon: React.ReactNode;
}

const DRILLS: DrillDef[] = [
  {
    id: 'rhythm',
    title: 'Ritim Çalışması',
    stat: 'speed',
    statLabel: 'Hız & Tempo',
    description: '3.8 saniyelik ritim çubuğunda art arda %85–100 bölgesini yakala (4 tur).',
    icon: <Activity className="w-5 h-5 text-amber-400" />,
  },
  {
    id: 'start',
    title: 'Start Çıkış Refleksi',
    stat: 'acceleration',
    statLabel: 'Hızlanma',
    description: 'Kapı ışığı yeşile döndüğü anda milisaniyelik tepkiyle çıkış yap (3 deneme).',
    icon: <Timer className="w-5 h-5 text-emerald-400" />,
  },
  {
    id: 'sprint',
    title: 'Kısa Mesafe Sprint Kadansı',
    stat: 'sprint',
    statLabel: 'Sprint',
    description: 'Sprint güç kadranı yeşil pik bölgesindeyken 5 patlayıcı vuruşu arka arkaya tuttur.',
    icon: <Zap className="w-5 h-5 text-rose-400" />,
  },
  {
    id: 'stamina',
    title: 'Uzun Mesafe Dayanıklılık',
    stat: 'stamina',
    statLabel: 'Dayanıklılık',
    description: 'Nabız ibresini mavi ekonomik aralıkta (%45–%65) 10 saniye boyunca dengede tut.',
    icon: <Flame className="w-5 h-5 text-sky-400" />,
  },
  {
    id: 'corner',
    title: 'Viraj İdeal Çizgi',
    stat: 'cornering',
    statLabel: 'Viraj',
    description: 'Sola/sağa kayan viraj apex çizgisini iç kulvar hedefinde tut.',
    icon: <Compass className="w-5 h-5 text-amber-300" />,
  },
  {
    id: 'wet',
    title: 'Islak Pist Dengeleme',
    stat: 'wetTrack',
    statLabel: 'Islak Pist',
    description: 'Kaygan zemindeki ani denge kaymalarını sol/sağ karşı hamleyle toparla.',
    icon: <Droplets className="w-5 h-5 text-cyan-400" />,
  },
];

export const TrainingCenterScreen: React.FC<TrainingCenterScreenProps> = ({
  horseName,
  onGrantTrainingReward,
  onStartTutorialRace,
  onBack,
}) => {
  const [activeDrill, setActiveDrill] = useState<DrillDef | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'done'>('ready');
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(0);
  const [feedback, setFeedback] = useState('');

  const [meter, setMeter] = useState(0);
  const [gateGreen, setGateGreen] = useState(false);
  const [targetPos, setTargetPos] = useState(50);
  const [playerPos, setPlayerPos] = useState(50);
  const gateGreenAtRef = useRef<number>(0);
  const holdTargetRef = useRef(0);
  const playerPosRef = useRef(50);
  const targetPosRef = useRef(50);
  const scoreRef = useRef(0);

  playerPosRef.current = playerPos;
  targetPosRef.current = targetPos;
  scoreRef.current = score;

  const startDrill = (drill: DrillDef) => {
    playUiSound('confirm', 0.4, false);
    setActiveDrill(drill);
    setPhase('playing');
    setScore(0);
    scoreRef.current = 0;
    setRound(1);
    setFeedback('');
    setMeter(0);
    setGateGreen(false);
    setPlayerPos(50);
    setTargetPos(50);
    holdTargetRef.current = 0;

    if (drill.id === 'start') {
      const delay = 1400 + Math.random() * 2000;
      setTimeout(() => {
        setGateGreen(true);
        gateGreenAtRef.current = performance.now();
      }, delay);
    }
  };

  useEffect(() => {
    if (!activeDrill || phase !== 'playing') return;

    let raf = 0;
    let last = performance.now();
    let elapsed = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      if (activeDrill.id === 'rhythm') {
        setMeter((m) => (m + (100 / 3.8) * dt) % 100);
      } else if (activeDrill.id === 'sprint') {
        setMeter((Math.sin(elapsed * 4.4) * 0.5 + 0.5) * 100);
      } else if (activeDrill.id === 'stamina') {
        setMeter((m) => {
          const nextM = Math.max(5, Math.min(98, m + (holdTargetRef.current ? 36 : -28) * dt));
          if (nextM >= 42 && nextM <= 68) {
            scoreRef.current = Math.min(100, scoreRef.current + dt * 15);
            setScore(scoreRef.current);
          }
          return nextM;
        });
        if (elapsed >= 8.5) {
          finishDrill(Math.round(scoreRef.current));
          return;
        }
      } else if (activeDrill.id === 'corner' || activeDrill.id === 'wet') {
        const nextTarget =
          50 + Math.sin(elapsed * (activeDrill.id === 'wet' ? 2.6 : 1.7)) * 34;
        setTargetPos(nextTarget);
        const diff = Math.abs(playerPosRef.current - nextTarget);
        if (diff < 12) {
          scoreRef.current = Math.min(100, scoreRef.current + dt * 18);
          setScore(scoreRef.current);
        }
        if (elapsed >= 8.5) {
          finishDrill(Math.round(scoreRef.current));
          return;
        }
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [activeDrill, phase]);

  const finishDrill = (finalScore: number) => {
    setScore(finalScore);
    setPhase('done');
    if (activeDrill && finalScore >= 60) {
      onGrantTrainingReward(activeDrill.stat, finalScore >= 85 ? 45 : 25);
    }
  };

  const handleActionPress = () => {
    if (!activeDrill || phase !== 'playing') return;

    if (activeDrill.id === 'rhythm') {
      const pts = meter >= 85 ? 25 : meter >= 68 ? 18 : 6;
      const msg = meter >= 85 ? 'Mükemmel! +25' : meter >= 68 ? 'İyi! +18' : 'Erken! +6';
      const nextScore = score + pts;
      setScore(nextScore);
      setFeedback(msg);
      setMeter(0);
      if (round >= 4) {
        finishDrill(nextScore);
      } else {
        setRound((r) => r + 1);
      }
    } else if (activeDrill.id === 'sprint') {
      const dist = Math.abs(meter - 80);
      const pts = dist <= 12 ? 20 : dist <= 22 ? 12 : 4;
      const nextScore = score + pts;
      setScore(nextScore);
      setFeedback(dist <= 12 ? 'Güçlü İtiş! +20' : 'Orta İtiş +12');
      if (round >= 5) {
        finishDrill(nextScore);
      } else {
        setRound((r) => r + 1);
      }
    } else if (activeDrill.id === 'start') {
      if (!gateGreen) {
        setFeedback('Erken çıkış! Tekrar hazır ol...');
        return;
      }
      const rt = performance.now() - gateGreenAtRef.current;
      const pts = rt < 260 ? 34 : rt < 420 ? 25 : 14;
      const nextScore = Math.min(100, score + pts);
      setScore(nextScore);
      setFeedback(`Tepki: ${Math.round(rt)}ms (+${pts})`);
      setGateGreen(false);
      if (round >= 3) {
        finishDrill(nextScore);
      } else {
        setRound((r) => r + 1);
        setTimeout(() => {
          setGateGreen(true);
          gateGreenAtRef.current = performance.now();
        }, 1200 + Math.random() * 1800);
      }
    }
  };

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg flex flex-col p-3 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden">
      <div className="max-w-5xl w-full lg:h-full mx-auto flex flex-col gap-3 sm:gap-4 lg:min-h-0">
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 pb-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-500" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-3xl text-slate-900 leading-none truncate">
                ANTRENMAN & EĞİTİM MERKEZİ
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-600 font-semibold mt-1 truncate">
                Aktif Safkan: <strong className="text-amber-700">{horseName}</strong> · Uygulamalı beceri idmanları
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              playUiSound('confirm', 0.4, false);
              onStartTutorialRace();
            }}
            className="min-h-[44px] flex items-center gap-2 px-4 py-2 clay-btn-emerald clay-press text-xs font-black whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            <span>Uygulamalı Eğitim Yarışı Başlat</span>
          </button>
        </header>

        {!activeDrill ? (
          <div className="anim-tab-panel lg:flex-1 lg:min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 lg:grid-rows-2 gap-3 sm:gap-4 pb-2">
            {DRILLS.map((d) => (
              <div
                key={d.id}
                className="p-4 clay-card flex flex-col justify-between gap-3 transition-transform hover:-translate-y-0.5 min-h-[180px] lg:min-h-0"
              >
                <div className="min-h-0">
                  <div className="flex items-center justify-between mb-2">
                    <div className="p-2.5 rounded-2xl clay-inset">
                      {d.icon}
                    </div>
                    <span className="text-xs font-extrabold text-amber-600">+{d.statLabel}</span>
                  </div>
                  <h3 className="font-display-turf font-black italic text-lg sm:text-xl text-slate-900 leading-tight truncate">
                    {d.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-snug line-clamp-2 sm:line-clamp-3">
                    {d.description}
                  </p>
                </div>
                <button
                  onClick={() => startDrill(d)}
                  className="shrink-0 min-h-[44px] w-full py-2 clay-cushion-amber font-display-turf font-black text-base tracking-wide whitespace-nowrap"
                >
                  ANTRENMANA BAŞLA
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 sm:p-6 clay-card max-w-2xl mx-auto w-full flex flex-col gap-5 my-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-2xl clay-inset shrink-0">{activeDrill.icon}</div>
                <h2 className="font-display-turf font-black italic text-2xl text-slate-900 truncate">
                  {activeDrill.title}
                </h2>
              </div>
              <button
                onClick={() => setActiveDrill(null)}
                className="min-h-[42px] px-3.5 clay-btn-cream clay-press text-xs font-extrabold text-slate-700 whitespace-nowrap shrink-0"
              >
                Listeye Dön
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 font-medium">{activeDrill.description}</p>

            {phase === 'playing' && (
              <div className="flex flex-col gap-4 py-1">
                <div className="flex justify-between text-xs font-extrabold text-slate-700">
                  <span>Tur / İlerleme: {round}</span>
                  <span className="font-mono text-amber-700 tabular-nums">
                    Puan: {Math.round(score)}/100
                  </span>
                </div>

                {(activeDrill.id === 'rhythm' || activeDrill.id === 'sprint') && (
                  <>
                    <div className="relative h-8 rounded-full clay-inset-dark overflow-hidden">
                      <div
                        className="absolute inset-y-0 bg-emerald-400/35 border-x-2 border-emerald-400"
                        style={{
                          left: activeDrill.id === 'rhythm' ? '85%' : '68%',
                          width: activeDrill.id === 'rhythm' ? '15%' : '24%',
                        }}
                      />
                      <div
                        className="h-full bg-gradient-to-r from-amber-300 to-amber-500 transition-none"
                        style={{ width: `${meter}%` }}
                      />
                    </div>
                    <button
                      onPointerDown={handleActionPress}
                      className="min-h-[52px] py-3.5 clay-cushion-amber font-display-turf font-black text-xl tracking-wide"
                    >
                      ZAMANLA VE BAS!
                    </button>
                  </>
                )}

                {activeDrill.id === 'start' && (
                  <>
                    <div
                      className={`h-24 rounded-3xl flex items-center justify-center font-display-turf font-black text-2xl ${
                        gateGreen ? 'clay-btn-emerald' : 'clay-btn-coral'
                      }`}
                    >
                      {gateGreen ? 'ÇIKIŞ YAP!' : 'KAPI KAPALI — BEKLE...'}
                    </div>
                    <button
                      onPointerDown={handleActionPress}
                      className="min-h-[52px] py-3.5 clay-cushion-amber font-display-turf font-black text-xl"
                    >
                      START ÇIKIŞI
                    </button>
                  </>
                )}

                {activeDrill.id === 'stamina' && (
                  <>
                    <div className="relative h-8 rounded-full clay-inset-dark overflow-hidden">
                      <div className="absolute inset-y-0 left-[45%] w-[20%] bg-sky-400/35 border-x-2 border-sky-400" />
                      <div
                        className="absolute top-0 bottom-0 w-2.5 bg-amber-400 rounded-full"
                        style={{ left: `${meter}%` }}
                      />
                    </div>
                    <button
                      onPointerDown={() => {
                        holdTargetRef.current = 1;
                        setScore((s) => Math.min(100, s + (meter >= 45 && meter <= 65 ? 8 : 2)));
                      }}
                      onPointerUp={() => (holdTargetRef.current = 0)}
                      onPointerLeave={() => (holdTargetRef.current = 0)}
                      className="min-h-[52px] py-3.5 clay-btn-sky clay-press font-extrabold text-sm"
                    >
                      TEMPOYU YÜKSELTMEK İÇİN BASILI TUT
                    </button>
                  </>
                )}

                {(activeDrill.id === 'corner' || activeDrill.id === 'wet') && (
                  <>
                    <div className="relative h-10 rounded-full clay-inset-dark overflow-hidden">
                      <div
                        className="absolute top-1 bottom-1 w-10 -ml-5 rounded-full bg-emerald-400/35 border-2 border-emerald-400"
                        style={{ left: `${targetPos}%` }}
                      />
                      <div
                        className="absolute top-1.5 bottom-1.5 w-3.5 -ml-1.5 rounded-full bg-amber-400"
                        style={{ left: `${playerPos}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={playerPos}
                      onChange={(e) => setPlayerPos(Number(e.target.value))}
                      className="w-full accent-amber-500 h-3"
                    />
                  </>
                )}

                {feedback && (
                  <div className="text-center text-sm font-extrabold text-amber-700">{feedback}</div>
                )}
              </div>
            )}

            {phase === 'done' && (
              <div className="p-5 clay-inset text-center flex flex-col gap-3">
                <div className="font-mono text-2xl font-black text-slate-900 tabular-nums">
                  Skor: {Math.round(score)} / 100
                </div>
                <div className="text-xs font-extrabold text-emerald-700">
                  {score >= 60
                    ? `Başarılı! +${score >= 85 ? 45 : 25} Kariyer XP ve ${activeDrill.statLabel} form artışı kazanıldı!`
                    : 'Gelişim için en az 60 puan gerekir. Tekrar dene!'}
                </div>
                <div className="flex flex-wrap gap-2 justify-center mt-2">
                  <button
                    onClick={() => startDrill(activeDrill)}
                    className="min-h-[44px] px-5 py-2 clay-btn-amber clay-press font-black text-xs whitespace-nowrap"
                  >
                    Tekrar Dene
                  </button>
                  <button
                    onClick={() => setActiveDrill(null)}
                    className="min-h-[44px] px-5 py-2 clay-btn-cream clay-press text-slate-800 font-extrabold text-xs whitespace-nowrap"
                  >
                    Diğer Antrenmanlar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

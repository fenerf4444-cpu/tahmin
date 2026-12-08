import { CAREER_STAGES, HIPPODROMES, HORSES, JOCKEYS } from '../data/roster';
import { PlayerInputState } from '../types/game';
import { FIXED_DT, RaceSimulationEngine } from './RaceSimulationEngine';
import { CURRENT_SAVE_SCHEMA_VERSION, createInitialCareerSave, migrateCareerSave } from './SaveGameManager';

export type StrategyName =
  | 'idle'
  | 'random'
  | 'spam_sprint'
  | 'good_rhythm'
  | 'pro_strategy';

export interface StrategyTestReport {
  strategy: StrategyName;
  avgRank: number;
  winRatePct: number;
  podiumRatePct: number;
  avgFinishTimeSec: number;
  avgRemainingStamina: number;
  avgMaxSpeedKmh: number;
}

export interface PhysicsCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface FullTestSuiteReport {
  physicsChecks: PhysicsCheckResult[];
  strategyComparison: StrategyTestReport[];
  timestamp: number;
}

function runSingleHeadlessRace(
  stageLevel: number,
  strategy: StrategyName,
  seed: number,
  horseIdx = 2 // Bold Pilot default
) {
  const stage = CAREER_STAGES[Math.min(CAREER_STAGES.length - 1, Math.max(0, stageLevel - 1))];
  const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
  const horse = HORSES[horseIdx % HORSES.length];
  const jockey = JOCKEYS[0];

  const sim = new RaceSimulationEngine({
    mode: 'career',
    raceName: stage.raceName,
    hippodrome: hippo,
    distanceMeters: stage.distanceMeters,
    surface: stage.surface,
    weather: stage.weather,
    playerHorse: horse,
    playerJockey: jockey,
    opponentCount: 9,
    aiDifficulty: stage.aiDifficulty,
    seed,
    stage,
  });

  // Skip countdown quickly
  for (let i = 0; i < 180; i++) {
    sim.step(FIXED_DT, {
      steer: 0,
      rhythmJustPressed: false,
      sprintJustPressed: false,
      easePaceHeld: false,
      lookYaw: 0,
    });
    if (sim.phase === 'racing') break;
  }

  let ticks = 0;
  let maxObsSpeed = 0;
  let naturalCruiseMaintained = true;

  while (sim.phase === 'racing' && ticks < 14000) {
    ticks++;
    const p = sim.getPlayerHorse();
    const rem = stage.distanceMeters - p.distance;
    const input: PlayerInputState = {
      steer: 0,
      rhythmJustPressed: false,
      sprintJustPressed: false,
      easePaceHeld: false,
      lookYaw: 0,
    };

    if (strategy === 'idle') {
      // No button presses at all
      if (sim.raceTimeSec > 4 && rem > 400 && p.stamina > 30 && p.speedKmh < 53.5) {
        naturalCruiseMaintained = false;
      }
    } else if (strategy === 'random') {
      if (ticks % 47 === 0) input.rhythmJustPressed = true;
      if (ticks % 73 === 0) input.sprintJustPressed = true;
      input.steer = Math.sin(ticks * 0.05) * 0.8;
    } else if (strategy === 'spam_sprint') {
      if (p.sprint.charges >= 1 && p.sprint.activeBoostRemaining <= 0.05) {
        input.sprintJustPressed = true;
      }
      if (p.rhythm.progress >= 30) input.rhythmJustPressed = true;
    } else if (strategy === 'good_rhythm') {
      if (p.rhythm.progress >= 86) input.rhythmJustPressed = true;
      if (rem < 350 && p.sprint.charges >= 1 && p.sprint.activeBoostRemaining <= 0.05) {
        input.sprintJustPressed = true;
      }
    } else if (strategy === 'pro_strategy') {
      // Hit perfect rhythm 86.5%+, hug inside rail on corners unless blocked, draft on straights, space sprints cleanly
      if (p.rhythm.progress >= 86.5) input.rhythmJustPressed = true;

      if (p.blockedAhead) {
        input.steer = p.lane < 4 ? 0.9 : -0.9;
      } else if (p.curvature > 0 && p.lane > 0.35) {
        input.steer = -0.9;
      } else if (p.lane > 1.8) {
        input.steer = -0.4;
      }

      const [, idealMax] = p.profile.idealRankRange;
      if (
        p.sprint.charges >= 1 &&
        p.sprint.activeBoostRemaining <= -0.82 &&
        !p.blockedAhead
      ) {
        if (rem < 380 && p.stamina > 8) {
          input.sprintJustPressed = true;
        } else if (p.rank > idealMax + 2 && p.sprint.charges >= 4 && p.stamina > 58) {
          input.sprintJustPressed = true;
        }
      }
    }

    sim.step(FIXED_DT, input);
    if (p.speedKmh > maxObsSpeed) maxObsSpeed = p.speedKmh;
  }

  const pFinal = sim.getPlayerHorse();
  return {
    rank: pFinal.rank,
    finishTimeSec: pFinal.noseCrossTimeSec ?? sim.raceTimeSec,
    remainingStamina: pFinal.stamina,
    maxSpeedKmh: maxObsSpeed,
    naturalCruiseMaintained,
  };
}

export function runAutomatedTestSuite(): FullTestSuiteReport {
  const physicsChecks: PhysicsCheckResult[] = [];
  const idleInput: PlayerInputState = {
    steer: 0,
    rhythmJustPressed: false,
    sprintJustPressed: false,
    easePaceHeld: false,
    lookYaw: 0,
  };

  // 1 & 2 & 8: Solid Collision Separation, Lane Bounds, Numerical Stability + Rhythm/Sprint/Cap
  {
    const sim = new RaceSimulationEngine({
      mode: 'free',
      raceName: 'QA Physics & Integrity',
      hippodrome: HIPPODROMES[0],
      distanceMeters: 2400,
      surface: 'turf',
      weather: 'sunny',
      playerHorse: HORSES[0],
      playerJockey: JOCKEYS[0],
      opponentCount: 9,
      aiDifficulty: 0.72,
      seed: 42,
    });
    for (let i = 0; i < 360; i++) {
      sim.step(FIXED_DT, idleInput);
    }
    const p = sim.getPlayerHorse();
    const startCharges = p.sprint.charges;

    sim.step(FIXED_DT, { ...idleInput, sprintJustPressed: true });
    for (let i = 0; i < 72; i++) {
      sim.step(FIXED_DT, idleInput);
    }
    const peakSingleSprintKmh = p.maxSpeedReachedKmh;

    for (let s = 0; s < 5; s++) {
      sim.step(FIXED_DT, { ...idleInput, sprintJustPressed: true });
    }
    const depletedToZero = startCharges === 5 && p.sprint.charges === 0;

    for (let i = 0; i < 340; i++) {
      sim.step(FIXED_DT, idleInput);
    }
    const regeneratedOne = p.sprint.charges >= 1;

    const beforeRhythm = p.rhythm.progress;
    sim.step(FIXED_DT, { ...idleInput, rhythmJustPressed: true });
    const afterRhythm = p.rhythm.progress;
    const rhythmResetOk = beforeRhythm > 5 && afterRhythm < 2.5;
    const speedWithinCap = peakSingleSprintKmh >= 61.5 && peakSingleSprintKmh <= 66.0;

    let minCenterDist = 999;
    let laneBoundsOk = true;
    let numericalOk = true;
    const maxLane = sim.track.config.laneCount - 1;

    for (let tick = 0; tick < 9500 && sim.phase === 'racing'; tick++) {
      sim.step(FIXED_DT, {
        steer: Math.sin(tick * 0.03) * 0.35,
        rhythmJustPressed: tick % 190 === 0,
        sprintJustPressed: false,
        easePaceHeld: false,
        lookYaw: 0,
      });
      if (tick % 4 === 0) {
        for (let i = 0; i < sim.horses.length; i++) {
          const a = sim.horses[i];
          if (
            !Number.isFinite(a.distance) ||
            !Number.isFinite(a.lane) ||
            !Number.isFinite(a.speedKmh) ||
            !Number.isFinite(a.stamina) ||
            !Number.isFinite(a.worldX) ||
            !Number.isFinite(a.worldZ)
          ) {
            numericalOk = false;
          }
          if (a.lane < -0.001 || a.lane > maxLane + 0.001) {
            laneBoundsOk = false;
          }
          if (a.distance > 90 && !a.finished) {
            for (let j = i + 1; j < sim.horses.length; j++) {
              const b = sim.horses[j];
              if (b.distance > 90 && !b.finished) {
                const dx = a.worldX - b.worldX;
                const dz = a.worldZ - b.worldZ;
                const d = Math.hypot(dx, dz);
                if (d < minCenterDist) minCenterDist = d;
              }
            }
          }
        }
      }
    }

    physicsChecks.push({
      name: 'Katı Çarpışma Ayrımı (İçinden Geçmeme)',
      passed: minCenterDist >= 0.72,
      detail: `Yarış boyunca en yakın at merkezi mesafesi: ${minCenterDist.toFixed(2)}m`,
    });
    physicsChecks.push({
      name: 'Kulvar Sınırları Korunması (0 – ' + maxLane + ')',
      passed: laneBoundsOk,
      detail: laneBoundsOk ? 'Tüm atlar pist kulvar sınırları içinde kaldı' : 'Kulvar sınırı ihlali tespit edildi',
    });
    physicsChecks.push({
      name: 'Sayısal Kararlılık (Sıfır NaN / Infinity)',
      passed: numericalOk,
      detail: numericalOk ? 'Tüm kinematik ve dünya koordinatları sonlu' : 'NaN veya Infinity tespit edildi',
    });
    physicsChecks.push({
      name: '5-Hak Stratejik Sprint Tüketimi & 5sn Yenilenme',
      passed: depletedToZero && regeneratedOne,
      detail: `Başlangıç: ${startCharges}, Tüketim sonrası: 0, 5.6sn sonrası: ${p.sprint.charges} hak`,
    });
    physicsChecks.push({
      name: 'Ritim Göstergesi Sıfırlama & Gerçekçi Hız Sınırı',
      passed: rhythmResetOk && speedWithinCap,
      detail: `Ritim: %${beforeRhythm.toFixed(1)}->%${afterRhythm.toFixed(1)} · Tepe: ${peakSingleSprintKmh.toFixed(1)} km/sa`,
    });
  }

  // 3. Inside Lane Shorter Distance on Curves
  {
    const sim = new RaceSimulationEngine({
      mode: 'free',
      raceName: 'QA Curve Geometry',
      hippodrome: HIPPODROMES[0],
      distanceMeters: 1600,
      surface: 'turf',
      weather: 'sunny',
      playerHorse: HORSES[0],
      playerJockey: JOCKEYS[0],
      opponentCount: 1,
      aiDifficulty: 0.5,
      seed: 99,
    });
    let curveDist = 0;
    for (let d = 0; d < 1600; d += 25) {
      if (sim.track.sampleHorsePosition(d, 0).curvature > 0) {
        curveDist = d;
        break;
      }
    }
    const innerRatio = sim.track.getCurvatureProgressRatio(curveDist, 0);
    const outerRatio = sim.track.getCurvatureProgressRatio(curveDist, 9);
    physicsChecks.push({
      name: 'İç Kulvar Viraj Mesafe Avantajı',
      passed: innerRatio > 1.0 && outerRatio < 1.0 && innerRatio > outerRatio,
      detail: `Viraj (${curveDist}m) İç: ${innerRatio.toFixed(3)}x | Dış: ${outerRatio.toFixed(3)}x`,
    });
  }

  // 4. Drafting Gain & Bounded Advantage + AI Style Separation across 3 seeds
  {
    let draftTicks = 0;
    let frontSum = 0;
    let frontN = 0;
    let closerSum = 0;
    let closerN = 0;

    for (const sSeed of [314, 512, 808]) {
      const sim = new RaceSimulationEngine({
        mode: 'free',
        raceName: 'QA Drafting & AI Styles',
        hippodrome: HIPPODROMES[0],
        distanceMeters: 1600,
        surface: 'turf',
        weather: 'sunny',
        playerHorse: HORSES[2],
        playerJockey: JOCKEYS[0],
        opponentCount: 9,
        aiDifficulty: 0.75,
        seed: sSeed,
      });
      let sampledMid = false;
      for (let t = 0; t < 4200 && sim.phase !== 'finished'; t++) {
        sim.step(FIXED_DT, idleInput);
        const p = sim.getPlayerHorse();
        if (p.draftingActive) draftTicks++;
        if (!sampledMid && sim.getLeader().distance >= 620) {
          sampledMid = true;
          for (const h of sim.horses) {
            if (h.isPlayer) continue;
            if (h.aiPlan.archetype === 'front_runner') {
              frontSum += h.rank;
              frontN++;
            } else if (
              h.aiPlan.archetype === 'late_closer' ||
              h.aiPlan.archetype === 'explosive_sprinter'
            ) {
              closerSum += h.rank;
              closerN++;
            }
          }
          break;
        }
      }
    }
    const frontAvg = frontN > 0 ? frontSum / frontN : 5;
    const closerAvg = closerN > 0 ? closerSum / closerN : 6;
    const styleSepOk = frontAvg < closerAvg;
    physicsChecks.push({
      name: 'Drafting (Rüzgâr Kesme) & AI Stil Ayrımı',
      passed: draftTicks > 0 && styleSepOk,
      detail: `Draft tick: ${draftTicks} · Ön Grup Ort: ${frontAvg.toFixed(1)} vs Kapanışçı: ${closerAvg.toFixed(1)}`,
    });
  }

  // 6. Seeded Determinism (Same Seed = Exact Identical Race)
  {
    const runA = runSingleHeadlessRace(2, 'good_rhythm', 777, 1);
    const runB = runSingleHeadlessRace(2, 'good_rhythm', 777, 1);
    const deterministic =
      runA.rank === runB.rank && Math.abs(runA.finishTimeSec - runB.finishTimeSec) < 0.0001;
    physicsChecks.push({
      name: 'Tohumlu Determinizm (Aynı Tohum = Aynı Sonuç)',
      passed: deterministic,
      detail: `Koşu A: ${runA.rank}. (${runA.finishTimeSec.toFixed(3)}s) · Koşu B: ${runB.rank}. (${runB.finishTimeSec.toFixed(3)}s)`,
    });
  }

  // 9. SaveGameManager Schema Migration & Round-Trip Integrity
  {
    const init = createInitialCareerSave();
    init.tokens = 740;
    init.highestUnlockedStage = 5;
    const raw = JSON.parse(JSON.stringify(init));
    delete raw.schemaVersion;
    const migrated = migrateCareerSave(raw);
    const corrupt = migrateCareerSave('corrupted_string');
    const saveOk =
      migrated !== null &&
      migrated.schemaVersion === CURRENT_SAVE_SCHEMA_VERSION &&
      migrated.tokens === 740 &&
      migrated.highestUnlockedStage === 5 &&
      corrupt === null;
    physicsChecks.push({
      name: 'SaveGameManager Göç & Bozuk Veri Koruması',
      passed: saveOk,
      detail: saveOk
        ? `Şema v${CURRENT_SAVE_SCHEMA_VERSION} doğrulandı · bozuk kayıt reddedildi`
        : 'Kayıt bütünlüğü doğrulaması başarısız',
    });
  }

  // 10. All 12 Career Stages Completable in Headless Mode
  {
    let completedCount = 0;
    for (const stage of CAREER_STAGES) {
      const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
      const sim = new RaceSimulationEngine({
        mode: 'career',
        raceName: stage.raceName,
        hippodrome: hippo,
        distanceMeters: stage.distanceMeters,
        surface: stage.surface,
        weather: stage.weather,
        playerHorse: HORSES[0],
        playerJockey: JOCKEYS[0],
        opponentCount: 7,
        aiDifficulty: stage.aiDifficulty,
        seed: 500 + stage.level,
        stage,
      });
      for (let t = 0; t < 11000 && sim.phase !== 'finished'; t++) {
        sim.step(FIXED_DT, {
          steer: 0,
          rhythmJustPressed: t % 175 === 0,
          sprintJustPressed: false,
          easePaceHeld: false,
          lookYaw: 0,
        });
      }
      if (sim.getPlayerHorse().finished && Number.isFinite(sim.getPlayerHorse().finishTimeSec)) {
        completedCount++;
      }
    }
    physicsChecks.push({
      name: `12 Türkiye Kariyer Etabı Başsız Tamamlama (${completedCount}/${CAREER_STAGES.length})`,
      passed: completedCount === CAREER_STAGES.length,
      detail: `${completedCount}/${CAREER_STAGES.length} etap sorunsuz tamamlandı`,
    });
  }

  // 7. Multi-Strategy Simulation Comparison across Stages 1, 4, 7
  const strategies: StrategyName[] = ['idle', 'random', 'spam_sprint', 'good_rhythm', 'pro_strategy'];
  const strategyComparison: StrategyTestReport[] = [];

  for (const strat of strategies) {
    let rankSum = 0;
    let wins = 0;
    let podiums = 0;
    let timeSum = 0;
    let stamSum = 0;
    let speedSum = 0;
    const runs = 6; // 2 seeds x 3 stages

    const stages = [1, 4, 7];
    for (let sIdx = 0; sIdx < stages.length; sIdx++) {
      for (let rep = 0; rep < 2; rep++) {
        const res = runSingleHeadlessRace(stages[sIdx], strat, 1000 + rep * 37 + sIdx * 11);
        rankSum += res.rank;
        if (res.rank === 1) wins++;
        if (res.rank <= 3) podiums++;
        timeSum += res.finishTimeSec;
        stamSum += res.remainingStamina;
        speedSum += res.maxSpeedKmh;
      }
    }

    strategyComparison.push({
      strategy: strat,
      avgRank: Math.round((rankSum / runs) * 10) / 10,
      winRatePct: Math.round((wins / runs) * 100),
      podiumRatePct: Math.round((podiums / runs) * 100),
      avgFinishTimeSec: Math.round((timeSum / runs) * 100) / 100,
      avgRemainingStamina: Math.round(stamSum / runs),
      avgMaxSpeedKmh: Math.round((speedSum / runs) * 10) / 10,
    });
  }

  const idleReport = strategyComparison.find((s) => s.strategy === 'idle')!;
  const proReport = strategyComparison.find((s) => s.strategy === 'pro_strategy')!;
  physicsChecks.push({
    name: 'Taktiksel Derinlik (Pro Strateji > Hareketsiz/Rastgele)',
    passed: proReport.avgRank < idleReport.avgRank,
    detail: `Pro Ort. Sıra: ${proReport.avgRank} | Hareketsiz Ort. Sıra: ${idleReport.avgRank}`,
  });

  return {
    physicsChecks,
    strategyComparison,
    timestamp: Date.now(),
  };
}

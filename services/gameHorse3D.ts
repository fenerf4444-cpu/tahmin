import * as THREE from 'three';
import { Horse } from '../types';
import { GamePowerProfile } from './gameTypes';
import { createJockeySilkTexture, createSaddleClothTexture } from './horseModel3D';

export interface ArticulatedLegRig {
  hipPivot: THREE.Group;
  kneePivot: THREE.Group;
  anklePivot: THREE.Group;
}

export interface GameHorseRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  neckPivot: THREE.Group;
  headPivot: THREE.Group;
  maneSegments: THREE.Group[];
  tailPivot: THREE.Group;
  tailTipPivot: THREE.Group;
  jockeyPivot: THREE.Group;
  whipArmPivot: THREE.Group;
  leftWhipArmPivot: THREE.Group;
  leftWhipMesh: THREE.Mesh;
  rightWhipMesh: THREE.Mesh;
  activeWhipSide: 'left' | 'right' | null;
  whipAnimTimer: number;
  legs: {
    frontLeft: ArticulatedLegRig;
    frontRight: ArticulatedLegRig;
    hindLeft: ArticulatedLegRig;
    hindRight: ArticulatedLegRig;
  };
  coatMaterial: THREE.MeshPhysicalMaterial;
  baseCoatColor: THREE.Color;
  sweatCoatColor: THREE.Color;
  shadowMesh: THREE.Mesh;
  playerRing: THREE.Mesh;
  focusRing: THREE.Mesh;
  cameraEyeAnchor: THREE.Object3D;
  disposables: Array<{ dispose: () => void }>;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
const coatTexCache = new Map<string, THREE.CanvasTexture>();

function getGameShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(8, 12, 20, 0.62)');
  grad.addColorStop(0.55, 'rgba(8, 12, 20, 0.24)');
  grad.addColorStop(1, 'rgba(8, 12, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedShadowTex = new THREE.CanvasTexture(canvas);
  return sharedShadowTex;
}

function getCoatTexture(coatHex: string, coatType: Horse['coatColor'], anisotropy: number): THREE.CanvasTexture {
  const key = `${coatType}_${coatHex}`;
  const existing = coatTexCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = coatHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle anatomical muscle & hair shading + dapple texture for kır
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (coatType === 'kır') {
    for (let i = 0; i < 160; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 4 + rand() * 9;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(255,255,255,0.16)' : 'rgba(100,116,139,0.14)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let i = 0; i < 1400; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, y, 2, 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  coatTexCache.set(key, tex);
  return tex;
}

function createArticulatedLeg(
  coatMat: THREE.Material,
  darkPointMat: THREE.Material,
  hoofMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
  upperLen: number,
  lowerLen: number,
  pasternLen: number,
  upperRadius: number,
  isHind: boolean
): ArticulatedLegRig {
  const hipPivot = new THREE.Group();

  // Upper thigh/shoulder muscle segment
  const upperGeo = new THREE.CylinderGeometry(upperRadius, upperRadius * 0.72, upperLen, 10);
  upperGeo.translate(0, -upperLen * 0.5, 0);
  const upperMesh = new THREE.Mesh(upperGeo, coatMat);
  upperMesh.castShadow = true;
  hipPivot.add(upperMesh);

  // Knee / Hock joint
  const kneePivot = new THREE.Group();
  kneePivot.position.set(0, -upperLen, 0);
  hipPivot.add(kneePivot);

  const jointGeo = new THREE.SphereGeometry(upperRadius * 0.72, 8, 8);
  const jointMesh = new THREE.Mesh(jointGeo, isHind ? coatMat : darkPointMat);
  kneePivot.add(jointMesh);

  // Lower cannon bone
  const lowerGeo = new THREE.CylinderGeometry(upperRadius * 0.58, upperRadius * 0.44, lowerLen, 9);
  lowerGeo.translate(0, -lowerLen * 0.5, 0);
  const lowerMesh = new THREE.Mesh(lowerGeo, darkPointMat);
  lowerMesh.castShadow = true;
  kneePivot.add(lowerMesh);

  // Fetlock / Pastern + Hoof
  const anklePivot = new THREE.Group();
  anklePivot.position.set(0, -lowerLen, 0);
  kneePivot.add(anklePivot);

  const pasternGeo = new THREE.CylinderGeometry(upperRadius * 0.43, upperRadius * 0.4, pasternLen, 8);
  pasternGeo.translate(0, -pasternLen * 0.5, 0);
  const pasternMesh = new THREE.Mesh(pasternGeo, darkPointMat);
  anklePivot.add(pasternMesh);

  const hoofGeo = new THREE.CylinderGeometry(upperRadius * 0.46, upperRadius * 0.56, 0.085, 10);
  hoofGeo.translate(0, -pasternLen - 0.04, 0.01);
  const hoofMesh = new THREE.Mesh(hoofGeo, hoofMat);
  hoofMesh.castShadow = true;
  anklePivot.add(hoofMesh);

  disposables.push(upperGeo, jointGeo, lowerGeo, pasternGeo, hoofGeo);

  return { hipPivot, kneePivot, anklePivot };
}

export function createGameHorseRig3D(
  horse: Horse,
  power: GamePowerProfile,
  isPlayer: boolean,
  anisotropy = 4
): GameHorseRig3D {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  root.userData.horseId = horse.id;

  const isArabian =
    power.breedType === 'Arap' ||
    horse.breed === 'Arap' ||
    /arap/i.test(horse.age || '');
  if (isArabian) {
    root.scale.set(0.95, 0.96, 0.92);
  } else {
    root.scale.set(1.0, 1.01, 1.03);
  }

  const baseCoatColor = new THREE.Color(power.coatHex);
  const sweatCoatColor = baseCoatColor.clone().multiplyScalar(0.68);
  const coatTex = getCoatTexture(power.coatHex, horse.coatColor, anisotropy);

  const coatMaterial = new THREE.MeshPhysicalMaterial({
    map: coatTex,
    color: baseCoatColor.clone(),
    roughness: 0.62,
    metalness: 0.04,
    clearcoat: 0.14,
    clearcoatRoughness: 0.42,
  });

  const hairHex = horse.coatColor === 'kır' ? '#94a3b8' : horse.coatColor === 'al' ? '#6d2e14' : '#18181b';
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hairHex),
    roughness: 0.86,
    metalness: 0.02,
  });
  const darkPointMat = new THREE.MeshStandardMaterial({
    color: horse.coatColor === 'kır' ? new THREE.Color('#64748b') : baseCoatColor.clone().multiplyScalar(0.55),
    roughness: 0.72,
    metalness: 0.02,
  });
  const hoofMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.38,
    metalness: 0.12,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x29180e,
    roughness: 0.44,
    metalness: 0.08,
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x09090b,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
  });

  disposables.push(coatMaterial, hairMat, darkPointMat, hoofMat, leatherMat, eyeMat);

  // 1. Grounded Contact Shadow + Rings (strictly on y = 0.02..0.03)
  const shadowGeo = new THREE.PlaneGeometry(2.35, 1.05);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getGameShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.024;
  root.add(shadowMesh);

  const playerRingGeo = new THREE.RingGeometry(0.54, 0.66, 32);
  const playerRingMat = new THREE.MeshBasicMaterial({
    color: isPlayer ? 0xf59e0b : new THREE.Color(power.silkPrimary),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: isPlayer ? 0.92 : 0.42,
    depthWrite: false,
  });
  const playerRing = new THREE.Mesh(playerRingGeo, playerRingMat);
  playerRing.rotation.x = -Math.PI / 2;
  playerRing.position.y = 0.028;
  playerRing.scale.set(0.84, 1.45, 1);
  playerRing.visible = false;
  root.add(playerRing);

  const focusGeo = new THREE.RingGeometry(0.68, 0.78, 32);
  const focusMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const focusRing = new THREE.Mesh(focusGeo, focusMat);
  focusRing.rotation.x = -Math.PI / 2;
  focusRing.position.y = 0.032;
  focusRing.scale.set(0.88, 1.5, 1);
  focusRing.visible = false;
  root.add(focusRing);

  disposables.push(shadowGeo, shadowMat, playerRingGeo, playerRingMat, focusGeo, focusMat);

  // 2. Horse Body Group (withers height ~1.46m -> hips/shoulders pivot at ~1.08m so hooves hit y=0)
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 1.08, 0);
  root.add(bodyGroup);

  // Sculpted Torso (Ribcage barrel + Chest + Hindquarters)
  const barrelGeo = new THREE.CapsuleGeometry(0.305, 0.86, 10, 18);
  barrelGeo.rotateX(Math.PI / 2);
  barrelGeo.scale(0.82, 1.06, 1.0);
  const barrelMesh = new THREE.Mesh(barrelGeo, coatMaterial);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  bodyGroup.add(barrelMesh);

  const chestGeo = new THREE.SphereGeometry(0.32, 14, 12);
  chestGeo.scale(0.84, 1.02, 1.04);
  const chestMesh = new THREE.Mesh(chestGeo, coatMaterial);
  chestMesh.position.set(0, 0.02, 0.42);
  chestMesh.castShadow = true;
  bodyGroup.add(chestMesh);

  const croupGeo = new THREE.SphereGeometry(0.325, 14, 12);
  croupGeo.scale(0.86, 1.03, 1.12);
  const croupMesh = new THREE.Mesh(croupGeo, coatMaterial);
  croupMesh.position.set(0, 0.03, -0.45);
  croupMesh.castShadow = true;
  bodyGroup.add(croupMesh);

  // Sculpted Withers & Sloping Shoulder Muscle
  const withersGeo = new THREE.CapsuleGeometry(0.20, 0.34, 8, 12);
  withersGeo.rotateX(Math.PI * 0.28);
  withersGeo.scale(0.84, 1.0, 1.06);
  const withersMesh = new THREE.Mesh(withersGeo, coatMaterial);
  withersMesh.position.set(0, 0.14, 0.44);
  withersMesh.castShadow = true;
  bodyGroup.add(withersMesh);

  disposables.push(barrelGeo, chestGeo, croupGeo, withersGeo);

  // 3. Neck, Head, Ears, Blinkers (KG), Bridle & Secondary-motion Mane
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.16, 0.54);
  neckPivot.rotation.x = 0.64; // Natural forward racing neck angle
  bodyGroup.add(neckPivot);

  const neckGeo = new THREE.CylinderGeometry(0.112, 0.22, 0.74, 12);
  neckGeo.translate(0, 0.34, 0);
  const neckMesh = new THREE.Mesh(neckGeo, coatMaterial);
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  // Neck Crest Ridge
  const crestGeo = new THREE.CapsuleGeometry(0.085, 0.50, 6, 10);
  const crestMesh = new THREE.Mesh(crestGeo, coatMaterial);
  crestMesh.position.set(0, 0.34, -0.085);
  crestMesh.rotation.x = -0.06;
  neckPivot.add(crestMesh);

  // Mane crest segments (secondary motion)
  const maneSegments: THREE.Group[] = [];
  const maneGeo = new THREE.BoxGeometry(0.05, 0.17, 0.12);
  for (let m = 0; m < 4; m++) {
    const segPivot = new THREE.Group();
    segPivot.position.set(0, 0.14 + m * 0.15, -0.14 + m * 0.015);
    const segMesh = new THREE.Mesh(maneGeo, hairMat);
    segMesh.position.set(0, 0, -0.04);
    segPivot.add(segMesh);
    neckPivot.add(segPivot);
    maneSegments.push(segPivot);
  }

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.68, 0.02);
  headPivot.rotation.x = 0.84; // Forward nose extension at gallop
  neckPivot.add(headPivot);

  const skullGeo = new THREE.CylinderGeometry(0.088, 0.125, 0.26, 10);
  skullGeo.translate(0, 0.11, 0);
  const skullMesh = new THREE.Mesh(skullGeo, coatMaterial);
  skullMesh.castShadow = true;
  headPivot.add(skullMesh);

  const muzzleGeo = new THREE.CylinderGeometry(0.054, 0.084, 0.25, 10);
  muzzleGeo.translate(0, 0.33, 0.01);
  const muzzleMesh = new THREE.Mesh(muzzleGeo, coatMaterial);
  muzzleMesh.castShadow = true;
  headPivot.add(muzzleMesh);

  const muzzleTipGeo = new THREE.SphereGeometry(0.056, 10, 8);
  muzzleTipGeo.scale(0.95, 0.85, 1.05);
  const muzzleTip = new THREE.Mesh(muzzleTipGeo, darkPointMat);
  muzzleTip.position.set(0, 0.44, 0.015);
  headPivot.add(muzzleTip);

  // Ears
  const earGeo = new THREE.ConeGeometry(0.032, 0.12, 6);
  const earL = new THREE.Mesh(earGeo, coatMaterial);
  earL.position.set(0.065, 0.04, -0.09);
  earL.rotation.set(-0.4, 0, -0.2);
  const earR = new THREE.Mesh(earGeo, coatMaterial);
  earR.position.set(-0.065, 0.04, -0.09);
  earR.rotation.set(-0.4, 0, 0.2);
  headPivot.add(earL, earR);

  // Eyes (with glossy clearcoat)
  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(0.092, 0.17, -0.04);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(-0.092, 0.17, -0.04);
  headPivot.add(eyeL, eyeR);

  // Program-Authentic TJK Tack & Equipment (KG, K, SKG, DB, YP)
  const equipUpper = (horse.equipment || '').toLocaleUpperCase('tr-TR');
  if (equipUpper.includes('KG')) {
    // Kapalı Gözlük (Full blinker cups)
    const cupGeo = new THREE.SphereGeometry(0.038, 8, 8, 0, Math.PI);
    const cupMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(power.silkPrimary),
      roughness: 0.42,
    });
    const cupL = new THREE.Mesh(cupGeo, cupMat);
    cupL.position.set(0.095, 0.17, -0.04);
    cupL.rotation.y = Math.PI * 0.5;
    const cupR = new THREE.Mesh(cupGeo, cupMat);
    cupR.position.set(-0.095, 0.17, -0.04);
    cupR.rotation.y = -Math.PI * 0.5;
    headPivot.add(cupL, cupR);
    disposables.push(cupGeo, cupMat);
  } else if (equipUpper.includes('SKG') || /\bK\b/.test(equipUpper)) {
    // Kulaklık / Yarım Gözlük (Ear hood + half shield in silk secondary)
    const hoodGeo = new THREE.ConeGeometry(0.036, 0.125, 6);
    const hoodMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(power.silkSecondary),
      roughness: 0.55,
    });
    const hL = new THREE.Mesh(hoodGeo, hoodMat);
    hL.position.set(0.066, 0.048, -0.092);
    hL.rotation.set(-0.4, 0, -0.2);
    const hR = new THREE.Mesh(hoodGeo, hoodMat);
    hR.position.set(-0.066, 0.048, -0.092);
    hR.rotation.set(-0.4, 0, 0.2);
    headPivot.add(hL, hR);
    disposables.push(hoodGeo, hoodMat);
  }

  if (equipUpper.includes('YP')) {
    // Yanak Peluşu (Sheepskin cheek rolls along bridle sides)
    const rollGeo = new THREE.CapsuleGeometry(0.018, 0.12, 4, 6);
    const rollMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 });
    const rL = new THREE.Mesh(rollGeo, rollMat);
    rL.position.set(0.088, 0.25, 0.01);
    const rR = new THREE.Mesh(rollGeo, rollMat);
    rR.position.set(-0.088, 0.25, 0.01);
    headPivot.add(rL, rR);
    disposables.push(rollGeo, rollMat);
  }

  // Noseband & Bridle leather strap (+ Dil Bağlı DB crimson/white strap)
  const nosebandGeo = new THREE.TorusGeometry(0.072, 0.012, 6, 16);
  const noseband = new THREE.Mesh(nosebandGeo, leatherMat);
  noseband.position.set(0, 0.36, 0.01);
  noseband.rotation.x = Math.PI / 2;
  headPivot.add(noseband);

  if (equipUpper.includes('DB')) {
    const dbGeo = new THREE.TorusGeometry(0.064, 0.011, 6, 14);
    const dbMat = new THREE.MeshStandardMaterial({ color: 0xfef2f2, roughness: 0.5 });
    const dbStrap = new THREE.Mesh(dbGeo, dbMat);
    dbStrap.position.set(0, 0.41, 0.012);
    dbStrap.rotation.x = Math.PI / 2;
    headPivot.add(dbStrap);
    disposables.push(dbGeo, dbMat);
  }

  // First-person Jockey POV camera anchor right behind horse ears
  const cameraEyeAnchor = new THREE.Object3D();
  cameraEyeAnchor.position.set(0, 0.72, -0.22);
  bodyGroup.add(cameraEyeAnchor);

  disposables.push(neckGeo, crestGeo, maneGeo, skullGeo, muzzleGeo, muzzleTipGeo, earGeo, eyeGeo, nosebandGeo);

  // 4. Tail (two-segment flowing whip tail)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.16, -0.74);
  bodyGroup.add(tailPivot);

  const tailTopGeo = new THREE.ConeGeometry(0.075, 0.42, 8);
  tailTopGeo.rotateX(-Math.PI * 0.65);
  tailTopGeo.translate(0, -0.1, -0.18);
  const tailTop = new THREE.Mesh(tailTopGeo, hairMat);
  tailPivot.add(tailTop);

  const tailTipPivot = new THREE.Group();
  tailTipPivot.position.set(0, -0.18, -0.34);
  tailPivot.add(tailTipPivot);
  const tailTipGeo = new THREE.ConeGeometry(0.055, 0.44, 8);
  tailTipGeo.rotateX(-Math.PI * 0.58);
  tailTipGeo.translate(0, -0.08, -0.2);
  const tailTip = new THREE.Mesh(tailTipGeo, hairMat);
  tailTipPivot.add(tailTip);
  disposables.push(tailTopGeo, tailTipGeo);

  // 5. Saddle & TJK Numbered Saddlecloth
  const clothTex = createSaddleClothTexture(horse.startNumber || '1', power.silkPrimary, anisotropy);
  const clothMat = new THREE.MeshStandardMaterial({
    map: clothTex,
    roughness: 0.7,
    metalness: 0.02,
  });
  const clothGeo = new THREE.BoxGeometry(0.54, 0.28, 0.46);
  const clothMesh = new THREE.Mesh(clothGeo, clothMat);
  clothMesh.position.set(0, 0.21, 0.02);
  bodyGroup.add(clothMesh);

  const saddleGeo = new THREE.BoxGeometry(0.42, 0.09, 0.38);
  const saddleMesh = new THREE.Mesh(saddleGeo, leatherMat);
  saddleMesh.position.set(0, 0.34, 0.04);
  bodyGroup.add(saddleMesh);
  disposables.push(clothTex, clothMat, clothGeo, saddleGeo);

  // 6. Jockey Rig (Silk jersey texture + Helmet + Breeches + Whip Arm)
  const silkTex = createJockeySilkTexture(
    power.silkPattern,
    power.silkPrimary,
    power.silkSecondary,
    anisotropy
  );
  const silkMat = new THREE.MeshPhysicalMaterial({
    map: silkTex,
    roughness: 0.38,
    metalness: 0.05,
    sheen: 0.65,
    sheenRoughness: 0.4,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(power.silkSecondary),
    roughness: 0.2,
    metalness: 0.15,
    clearcoat: 0.9,
  });
  const breechesMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.65 });

  const jockeyPivot = new THREE.Group();
  jockeyPivot.position.set(0, 0.39, 0.06);
  bodyGroup.add(jockeyPivot);

  // Legs gripping saddle
  const legGeo = new THREE.CapsuleGeometry(0.052, 0.32, 6, 8);
  const jLegL = new THREE.Mesh(legGeo, breechesMat);
  jLegL.position.set(0.22, -0.05, 0.02);
  jLegL.rotation.set(0.45, 0, -0.18);
  const jLegR = new THREE.Mesh(legGeo, breechesMat);
  jLegR.position.set(-0.22, -0.05, 0.02);
  jLegR.rotation.set(0.45, 0, 0.18);
  jockeyPivot.add(jLegL, jLegR);

  // Crouched Jockey Torso
  const jTorsoGeo = new THREE.CapsuleGeometry(0.125, 0.28, 8, 12);
  const jTorso = new THREE.Mesh(jTorsoGeo, silkMat);
  jTorso.position.set(0, 0.18, 0.12);
  jTorso.rotation.x = 1.05; // Aerodynamic racing crouch
  jTorso.castShadow = true;
  jockeyPivot.add(jTorso);

  // Jockey Head + Helmet + Visor
  const jHeadGeo = new THREE.SphereGeometry(0.088, 12, 10);
  const jHead = new THREE.Mesh(jHeadGeo, skinMat);
  jHead.position.set(0, 0.31, 0.33);
  jockeyPivot.add(jHead);

  const helmetGeo = new THREE.SphereGeometry(0.098, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0, 0.32, 0.33);
  helmet.rotation.x = -0.25;
  jockeyPivot.add(helmet);

  // Left whip arm (+X side) + Right whip arm (-X side)
  const armGeo = new THREE.CapsuleGeometry(0.038, 0.26, 6, 8);
  const whipGeo = new THREE.CylinderGeometry(0.006, 0.011, 0.44, 6);
  whipGeo.rotateX(Math.PI * 0.65);
  whipGeo.translate(0, -0.02, -0.14);

  const leftWhipArmPivot = new THREE.Group();
  leftWhipArmPivot.position.set(0.14, 0.22, 0.21);
  jockeyPivot.add(leftWhipArmPivot);
  const armL = new THREE.Mesh(armGeo, silkMat);
  armL.position.set(0, -0.04, 0.12);
  armL.rotation.set(1.25, 0, -0.15);
  leftWhipArmPivot.add(armL);
  const leftWhipMesh = new THREE.Mesh(whipGeo, leatherMat);
  leftWhipMesh.visible = false;
  leftWhipArmPivot.add(leftWhipMesh);

  const whipArmPivot = new THREE.Group();
  whipArmPivot.position.set(-0.14, 0.22, 0.21);
  jockeyPivot.add(whipArmPivot);
  const armR = new THREE.Mesh(armGeo, silkMat);
  armR.position.set(0, -0.04, 0.12);
  armR.rotation.set(1.2, 0, 0.12);
  whipArmPivot.add(armR);
  const rightWhipMesh = new THREE.Mesh(whipGeo, leatherMat);
  rightWhipMesh.visible = true;
  whipArmPivot.add(rightWhipMesh);

  // Taut leather reins connecting jockey hands forward to bridle sides
  const reinGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.56, 6);
  reinGeo.rotateX(Math.PI / 2);
  const reinL = new THREE.Mesh(reinGeo, leatherMat);
  reinL.position.set(0.11, 0.16, 0.54);
  reinL.rotation.set(0.12, 0.05, 0);
  const reinR = new THREE.Mesh(reinGeo, leatherMat);
  reinR.position.set(-0.11, 0.16, 0.54);
  reinR.rotation.set(0.12, -0.05, 0);
  jockeyPivot.add(reinL, reinR);

  disposables.push(
    silkTex,
    silkMat,
    helmetMat,
    breechesMat,
    skinMat,
    legGeo,
    jTorsoGeo,
    jHeadGeo,
    helmetGeo,
    armGeo,
    whipGeo,
    reinGeo
  );

  // 7. 4 Articulated 3-Joint Legs (Front: upper 0.40 + lower 0.36 + pastern 0.16 + hoof 0.08 = 1.00m)
  const frontLeft = createArticulatedLeg(coatMaterial, darkPointMat, hoofMat, disposables, 0.40, 0.36, 0.16, 0.078, false);
  frontLeft.hipPivot.position.set(0.175, -0.07, 0.44);
  const frontRight = createArticulatedLeg(coatMaterial, darkPointMat, hoofMat, disposables, 0.40, 0.36, 0.16, 0.078, false);
  frontRight.hipPivot.position.set(-0.175, -0.07, 0.44);

  const hindLeft = createArticulatedLeg(coatMaterial, darkPointMat, hoofMat, disposables, 0.44, 0.38, 0.16, 0.095, true);
  hindLeft.hipPivot.position.set(0.185, -0.05, -0.48);
  const hindRight = createArticulatedLeg(coatMaterial, darkPointMat, hoofMat, disposables, 0.44, 0.38, 0.16, 0.095, true);
  hindRight.hipPivot.position.set(-0.185, -0.05, -0.48);

  bodyGroup.add(frontLeft.hipPivot, frontRight.hipPivot, hindLeft.hipPivot, hindRight.hipPivot);

  return {
    root,
    bodyGroup,
    neckPivot,
    headPivot,
    maneSegments,
    tailPivot,
    tailTipPivot,
    jockeyPivot,
    whipArmPivot,
    leftWhipArmPivot,
    leftWhipMesh,
    rightWhipMesh,
    activeWhipSide: null,
    whipAnimTimer: 0,
    legs: { frontLeft, frontRight, hindLeft, hindRight },
    coatMaterial,
    baseCoatColor,
    sweatCoatColor,
    shadowMesh,
    playerRing,
    focusRing,
    cameraEyeAnchor,
    disposables,
  };
}

export function triggerGameHorseWhip3D(rig: GameHorseRig3D, side: 'left' | 'right') {
  rig.activeWhipSide = side;
  rig.whipAnimTimer = 0.36;
}

function animateLegCycle(leg: ArticulatedLegRig, phase: number, amp: number, isHind: boolean) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  if (isHind) {
    // Hindquarters drive forward and push back
    leg.hipPivot.rotation.x = s * 0.62 * amp + 0.12 * amp;
    leg.kneePivot.rotation.x = -Math.max(0, c) * 0.72 * amp - 0.18 * amp;
    leg.anklePivot.rotation.x = Math.max(0, -s) * 0.48 * amp;
  } else {
    // Forelimbs reach forward and tuck under chest at flight phase
    leg.hipPivot.rotation.x = s * 0.68 * amp;
    leg.kneePivot.rotation.x = Math.max(0, -c) * 0.92 * amp;
    leg.anklePivot.rotation.x = Math.max(0, s) * 0.42 * amp;
  }
}

/**
 * Updates 4-beat anatomical gallop kinematics, secondary mane/tail motion,
 * dynamic sweat sheen from fatigue, and exact hoof-to-ground stance grounding!
 */
export function updateGameHorseAnimation3D(
  rig: GameHorseRig3D,
  phase: number,
  speedNorm: number,
  leanAngle: number,
  fatigue: number,
  isSprinting: boolean
) {
  const amp = THREE.MathUtils.clamp(speedNorm, 0, 1.35);

  // Coat sweat darkening & clearcoat gloss increase with effort/fatigue
  const sweatMix = THREE.MathUtils.clamp(fatigue * 0.85, 0, 0.85);
  rig.coatMaterial.color.copy(rig.baseCoatColor).lerp(rig.sweatCoatColor, sweatMix);
  rig.coatMaterial.roughness = THREE.MathUtils.lerp(0.62, 0.28, sweatMix);
  rig.coatMaterial.clearcoat = THREE.MathUtils.lerp(0.14, 0.72, sweatMix);

  if (amp < 0.04) {
    // Standing alert in starting stall with hooves firmly planted at y = 0
    rig.bodyGroup.position.y = 1.07;
    rig.bodyGroup.rotation.set(0, 0, 0);
    rig.neckPivot.rotation.x = 0.56 + Math.sin(phase * 1.5) * 0.03;
    rig.headPivot.rotation.x = 0.9;
    rig.jockeyPivot.rotation.x = 0;
    rig.whipArmPivot.rotation.x = 0;
    [rig.legs.frontLeft, rig.legs.frontRight, rig.legs.hindLeft, rig.legs.hindRight].forEach((l) => {
      l.hipPivot.rotation.x = 0;
      l.kneePivot.rotation.x = 0;
      l.anklePivot.rotation.x = 0;
    });
    rig.shadowMesh.scale.set(1, 1, 1);
    return;
  }

  // Authentic 4-beat gallop phase offsets (LH -> RH -> LF -> RF)
  animateLegCycle(rig.legs.hindLeft, phase, amp, true);
  animateLegCycle(rig.legs.hindRight, phase + 0.34 * Math.PI, amp, true);
  animateLegCycle(rig.legs.frontLeft, phase + 1.02 * Math.PI, amp, false);
  animateLegCycle(rig.legs.frontRight, phase + 1.32 * Math.PI, amp, false);

  // Suspension arc kept realistic so stance hooves always meet y=0 cleanly
  const bounce = Math.abs(Math.sin(phase)) * 0.075 * amp;
  rig.bodyGroup.position.y = 1.04 + bounce;
  rig.bodyGroup.rotation.x = Math.cos(phase) * 0.065 * amp;
  rig.bodyGroup.rotation.z = THREE.MathUtils.clamp(leanAngle, -0.22, 0.22);

  // Neck & Head counter-balance pumping
  rig.neckPivot.rotation.x = 0.68 + Math.sin(phase + 0.5) * 0.14 * amp + (isSprinting ? 0.12 : 0);
  rig.headPivot.rotation.x = 0.84 - Math.sin(phase + 0.5) * 0.1 * amp;

  // Secondary motion: Mane & Tail ripple
  for (let m = 0; m < rig.maneSegments.length; m++) {
    rig.maneSegments[m].rotation.z = Math.sin(phase * 2 - m * 0.6) * 0.18 * amp;
    rig.maneSegments[m].rotation.x = -0.35 * amp + Math.cos(phase - m * 0.5) * 0.12 * amp;
  }
  rig.tailPivot.rotation.x = -0.22 * amp + Math.sin(phase * 1.1) * 0.15 * amp;
  rig.tailTipPivot.rotation.x = Math.sin(phase * 1.1 - 0.8) * 0.22 * amp;

  // Jockey rhythm & left/right whip motion
  rig.jockeyPivot.rotation.x = Math.sin(phase) * 0.1 * amp + (isSprinting ? 0.18 : 0);
  if (rig.whipAnimTimer > 0) {
    rig.whipAnimTimer = Math.max(0, rig.whipAnimTimer - 0.016);
    const swing = Math.sin((1 - rig.whipAnimTimer / 0.36) * Math.PI) * 1.15;
    if (rig.activeWhipSide === 'left') {
      rig.leftWhipMesh.visible = true;
      rig.rightWhipMesh.visible = false;
      rig.leftWhipArmPivot.rotation.x = -swing;
      rig.whipArmPivot.rotation.x = Math.sin(phase) * 0.08;
    } else {
      rig.rightWhipMesh.visible = true;
      rig.leftWhipMesh.visible = false;
      rig.whipArmPivot.rotation.x = -swing;
      rig.leftWhipArmPivot.rotation.x = Math.sin(phase) * 0.08;
    }
  } else {
    rig.leftWhipMesh.visible = false;
    rig.rightWhipMesh.visible = isSprinting;
    rig.leftWhipArmPivot.rotation.x = Math.sin(phase) * 0.08;
    rig.whipArmPivot.rotation.x = isSprinting ? Math.sin(phase * 2.2) * 0.55 : Math.sin(phase) * 0.08;
  }

  const shadowScale = 1 - bounce * 1.1;
  rig.shadowMesh.scale.set(shadowScale, shadowScale, 1);
}

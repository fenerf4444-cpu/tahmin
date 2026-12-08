import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { HORSES, JOCKEYS } from '../data/roster';
import { buildHorseRig, HorseRig, updateHorseRigAnimation } from '../engine/HorseMeshBuilder';
import { createSurfaceTexture } from '../engine/ProceduralTextures';
import { detectWebGLCapabilities } from '../engine/WebGLCaps';
import { EquippedHorseGear, HorseProfile, JockeyProfile } from '../types/game';

export type ShowcaseMode = 'title' | 'hub' | 'horse' | 'jockey' | 'stable';

interface Showcase3DCanvasProps {
  mode: ShowcaseMode;
  horse: HorseProfile;
  jockey: JockeyProfile;
  autoRotate?: boolean;
  equippedGear?: EquippedHorseGear;
  onHorseTap?: () => void;
}

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _particleDummy = new THREE.Object3D();
const _studioBgColor = new THREE.Color('#5690dc');
const _studioFogColor = new THREE.Color('#7eb2ec');
const _titleBgColor = new THREE.Color('#284b80');
const _titleFogColor = new THREE.Color('#3b6298');

interface TitleDustState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
}

export const Showcase3DCanvas: React.FC<Showcase3DCanvasProps> = ({
  mode,
  horse,
  jockey,
  autoRotate = true,
  equippedGear,
  onHorseTap,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({ mode, horse, jockey, autoRotate, equippedGear, onHorseTap });
  propsRef.current = { mode, horse, jockey, autoRotate, equippedGear, onHorseTap };
  const [contextLost, setContextLost] = useState(false);

  const yawOffsetRef = useRef(0.55);
  const pitchOffsetRef = useRef(0.18);
  const zoomOffsetRef = useRef(1.0);
  const draggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const pointerDownStartRef = useRef({ x: 0, y: 0 });
  const tapBounceRef = useRef(0);
  const rebuildRigRef = useRef<(() => void) | null>(null);

  const gearKey = JSON.stringify(equippedGear ?? {});
  useEffect(() => {
    rebuildRigRef.current?.();
  }, [horse.id, jockey.id, mode, gearKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const webglCaps = detectWebGLCapabilities();
    const isSoftwareGl = webglCaps.isSoftwareGl;
    const isConstrainedCaps = webglCaps.isConstrainedCaps;
    const isCompactGpu =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 640);
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isCompactGpu || isConstrainedCaps ? 1.5 : 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    let frameId = 0;
    let disposed = false;
    let isContextLost = renderer.getContext().isContextLost();

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      setContextLost(true);
    };
    const onContextRestored = () => {
      isContextLost = false;
      setContextLost(false);
      if (!disposed) {
        lastTime = performance.now();
        frameId = requestAnimationFrame(tick);
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = _studioBgColor.clone();
    const sceneFog = new THREE.FogExp2('#7eb2ec', 0.011);
    scene.fog = sceneFog;

    let envTex: THREE.Texture | null = null;
    if (!isContextLost && !renderer.getContext().isContextLost()) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      scene.environment = envTex;
      pmrem.dispose();
    }

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 200);

    // 4-Point Equestrian Lighting Rig (dynamically adapts between Studio Podium & Golden-Hour Race Title)
    const keyLight = new THREE.DirectionalLight('#fff3df', 2.25);
    keyLight.position.set(6.5, 9.5, 6.2);
    keyLight.castShadow = !isSoftwareGl;
    const shadowRes = isSoftwareGl || isCompactGpu || isConstrainedCaps ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#bfd9fc', 0.84);
    fillLight.position.set(-5.8, 4.2, 6.4);
    scene.add(fillLight);

    const bounceLight = new THREE.DirectionalLight('#857258', 0.34);
    bounceLight.position.set(1.5, -4, 3.5);
    scene.add(bounceLight);

    const hemiLight = new THREE.HemisphereLight('#bfd8f8', '#2d261c', 0.78);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight('#fde68a', 1.24);
    rimLight.position.set(-6.5, 5.2, -6.2);
    scene.add(rimLight);

    // Studio Softbox Area Lights for sculpted coat & silk specular sheen (skipped on constrained/software WebGL)
    let softboxKey: THREE.RectAreaLight | null = null;
    let softboxRim: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl && !isCompactGpu && !isConstrainedCaps) {
      RectAreaLightUniformsLib.init();
      softboxKey = new THREE.RectAreaLight('#fff7eb', 2.6, 5.6, 3.0);
      softboxKey.position.set(3.8, 4.9, 3.6);
      softboxKey.lookAt(0, 1.25, 0);
      scene.add(softboxKey);

      softboxRim = new THREE.RectAreaLight('#bae6fd', 1.85, 5.2, 2.5);
      softboxRim.position.set(-4.2, 4.1, -3.5);
      softboxRim.lookAt(0, 1.25, 0);
      scene.add(softboxRim);
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const turfTex = createSurfaceTexture('turf', false, maxAniso).clone();
    turfTex.needsUpdate = true;
    const groundGeo = new THREE.CircleGeometry(45, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: turfTex,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.28,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    scene.add(ground);

    const ringGeo = new THREE.TorusGeometry(14, 0.09, 6, 48);
    ringGeo.rotateX(Math.PI / 2);
    const railMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 });
    const railRing = new THREE.Mesh(ringGeo, railMat);
    railRing.position.y = 1.05;
    scene.add(railRing);

    // Multi-tier Broadcast Paddock Showcase Plinth
    const podiumGroup = new THREE.Group();
    scene.add(podiumGroup);

    const podiumGeo = new THREE.CylinderGeometry(2.38, 2.68, 0.12, 48);
    const podiumMat = new THREE.MeshStandardMaterial({
      color: '#345896',
      roughness: 0.36,
      metalness: 0.18,
    });
    const podium = new THREE.Mesh(podiumGeo, podiumMat);
    podium.position.y = 0.06;
    podium.receiveShadow = true;
    podiumGroup.add(podium);

    const podiumTopGeo = new THREE.CylinderGeometry(2.16, 2.24, 0.04, 48);
    const podiumTopMat = new THREE.MeshStandardMaterial({
      color: '#e5f0fc',
      roughness: 0.42,
      metalness: 0.08,
    });
    const podiumTop = new THREE.Mesh(podiumTopGeo, podiumTopMat);
    podiumTop.position.y = 0.13;
    podiumTop.receiveShadow = true;
    podiumGroup.add(podiumTop);

    const podiumTrimGeo = new THREE.TorusGeometry(2.28, 0.028, 10, 64);
    podiumTrimGeo.rotateX(Math.PI / 2);
    const podiumTrimMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.24,
      metalness: 0.65,
    });
    const podiumTrim = new THREE.Mesh(podiumTrimGeo, podiumTrimMat);
    podiumTrim.position.y = 0.122;
    podiumGroup.add(podiumTrim);

    const podiumInnerRingGeo = new THREE.TorusGeometry(1.56, 0.016, 8, 64);
    podiumInnerRingGeo.rotateX(Math.PI / 2);
    const podiumInnerRingMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      roughness: 0.28,
      metalness: 0.48,
    });
    const podiumInnerRing = new THREE.Mesh(podiumInnerRingGeo, podiumInnerRingMat);
    podiumInnerRing.position.y = 0.151;
    podiumGroup.add(podiumInnerRing);

    // ── Title Opening Live Race Stage (shown only in mode === 'title') ──
    const titleStageGroup = new THREE.Group();
    scene.add(titleStageGroup);

    const titleTurfTex = createSurfaceTexture('turf', false, maxAniso).clone();
    titleTurfTex.needsUpdate = true;
    titleTurfTex.wrapS = THREE.RepeatWrapping;
    titleTurfTex.wrapT = THREE.RepeatWrapping;
    titleTurfTex.repeat.set(18, 4.5);

    const titleTrackGeo = new THREE.PlaneGeometry(130, 26);
    titleTrackGeo.rotateX(-Math.PI / 2);
    const titleTrackMat = new THREE.MeshStandardMaterial({
      map: titleTurfTex,
      roughness: 0.84,
      metalness: 0.03,
      envMapIntensity: 0.22,
    });
    const titleTrackMesh = new THREE.Mesh(titleTrackGeo, titleTrackMat);
    titleTrackMesh.receiveShadow = true;
    titleStageGroup.add(titleTrackMesh);

    const infieldGeo = new THREE.PlaneGeometry(130, 32);
    infieldGeo.rotateX(-Math.PI / 2);
    const infieldMat = new THREE.MeshStandardMaterial({
      color: '#1d4d2c',
      roughness: 0.94,
      metalness: 0.0,
    });
    const infieldMesh = new THREE.Mesh(infieldGeo, infieldMat);
    infieldMesh.position.set(0, -0.02, -22);
    infieldMesh.receiveShadow = true;
    titleStageGroup.add(infieldMesh);

    // Continuous white rails (inner & outer)
    const railBarGeo = new THREE.CylinderGeometry(0.055, 0.055, 130, 8);
    railBarGeo.rotateZ(Math.PI / 2);
    const whiteRailMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.34,
      metalness: 0.12,
    });
    const innerTopRail = new THREE.Mesh(railBarGeo, whiteRailMat);
    innerTopRail.position.set(0, 1.08, -5.6);
    innerTopRail.castShadow = !isSoftwareGl;
    titleStageGroup.add(innerTopRail);

    const innerMidRail = new THREE.Mesh(railBarGeo, whiteRailMat);
    innerMidRail.position.set(0, 0.56, -5.6);
    titleStageGroup.add(innerMidRail);

    const outerTopRail = new THREE.Mesh(railBarGeo, whiteRailMat);
    outerTopRail.position.set(0, 1.08, 5.8);
    titleStageGroup.add(outerTopRail);

    // Scrolling rail posts via InstancedMesh (56 posts: 28 inner + 28 outer)
    const POST_PAIRS = 28;
    const postGeo = new THREE.CylinderGeometry(0.048, 0.055, 1.14, 7);
    const postInst = new THREE.InstancedMesh(postGeo, whiteRailMat, POST_PAIRS * 2);
    postInst.castShadow = !isSoftwareGl;
    titleStageGroup.add(postInst);

    // Distant Grandstand Silhouette & Floodlight Towers for Stadium Depth
    const standGeo = new THREE.BoxGeometry(64, 7.2, 6);
    const standMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.85,
      metalness: 0.15,
    });
    const standMesh = new THREE.Mesh(standGeo, standMat);
    standMesh.position.set(4, 3.6, -24);
    titleStageGroup.add(standMesh);

    const roofGeo = new THREE.BoxGeometry(68, 0.7, 8.5);
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.5,
      metalness: 0.35,
    });
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.set(4, 7.6, -23.2);
    titleStageGroup.add(roofMesh);

    const floodGeo = new THREE.PlaneGeometry(4.2, 1.1);
    const floodMat = new THREE.MeshBasicMaterial({
      color: '#ffedd5',
      transparent: true,
      opacity: 0.78,
    });
    const floodMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const fm = new THREE.Mesh(floodGeo, floodMat);
      fm.position.set(-18 + i * 14.5, 8.8, -21);
      titleStageGroup.add(fm);
      floodMeshes.push(fm);
    }

    // Distance marker poles scrolling along inner rail
    const distPoleGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 10);
    const distPoleMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.35 });
    const distTopGeo = new THREE.BoxGeometry(0.55, 0.42, 0.14);
    const distTopMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
    const distMarkers: { group: THREE.Group; x: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(distPoleGeo, distPoleMat);
      pole.position.y = 1.1;
      const cap = new THREE.Mesh(distTopGeo, distTopMat);
      cap.position.y = 2.05;
      g.add(pole, cap);
      const startX = -24 + i * 26;
      g.position.set(startX, 0, -5.9);
      titleStageGroup.add(g);
      distMarkers.push({ group: g, x: startX });
    }

    // Pooled Hoof Turf Clods & Dust Puffs for Title Pack Race
    const CLOD_COUNT = 110;
    const clodGeo = new THREE.DodecahedronGeometry(0.055, 0);
    const clodMat = new THREE.MeshStandardMaterial({
      color: '#3f2e1d',
      roughness: 0.92,
      metalness: 0.0,
    });
    const clodInst = new THREE.InstancedMesh(clodGeo, clodMat, CLOD_COUNT);
    clodInst.frustumCulled = false;
    titleStageGroup.add(clodInst);
    const clodPool: TitleDustState[] = Array.from({ length: CLOD_COUNT }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 0.5,
      scale: 1,
    }));
    let clodCursor = 0;

    const DUST_COUNT = 54;
    const dustGeo = new THREE.DodecahedronGeometry(0.22, 1);
    const dustMat = new THREE.MeshStandardMaterial({
      color: '#e6d3b3',
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, DUST_COUNT);
    dustInst.frustumCulled = false;
    titleStageGroup.add(dustInst);
    const dustPool: TitleDustState[] = Array.from({ length: DUST_COUNT }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 0.85,
      scale: 1,
    }));
    let dustCursor = 0;

    const spawnTitleSpray = (hx: number, hz: number) => {
      const c = clodPool[clodCursor];
      clodCursor = (clodCursor + 1) % CLOD_COUNT;
      c.active = true;
      c.x = hx - 0.75 + (Math.random() - 0.5) * 0.45;
      c.y = 0.08 + Math.random() * 0.08;
      c.z = hz + (Math.random() - 0.5) * 0.32;
      c.vx = -10.5 - Math.random() * 5.0;
      c.vy = 1.6 + Math.random() * 2.1;
      c.vz = (Math.random() - 0.5) * 1.1;
      c.age = 0;
      c.life = 0.42 + Math.random() * 0.22;
      c.scale = 0.7 + Math.random() * 0.75;

      if (Math.random() < 0.45) {
        const d = dustPool[dustCursor];
        dustCursor = (dustCursor + 1) % DUST_COUNT;
        d.active = true;
        d.x = hx - 0.9;
        d.y = 0.16;
        d.z = hz + (Math.random() - 0.5) * 0.35;
        d.vx = -8.2 - Math.random() * 2.5;
        d.vy = 0.45 + Math.random() * 0.65;
        d.vz = (Math.random() - 0.5) * 0.6;
        d.age = 0;
        d.life = 0.65 + Math.random() * 0.35;
        d.scale = 0.7 + Math.random() * 0.8;
      }
    };

    let mainRig: HorseRig | null = null;
    const titleRunners: {
      rig: HorseRig;
      phase: number;
      laneZ: number;
      baseX: number;
      surgeFreq: number;
      surgePhase: number;
      surgeAmp: number;
      weaveAmp: number;
      legLength: number;
      bodyLength: number;
      sprayAccum: number;
    }[] = [];

    const setupShowcaseModels = () => {
      if (disposed || isContextLost) return;
      if (mainRig) {
        scene.remove(mainRig.root);
        mainRig.dispose();
        mainRig = null;
      }
      while (titleRunners.length > 0) {
        const item = titleRunners.pop()!;
        scene.remove(item.rig.root);
        item.rig.dispose();
      }

      const cur = propsRef.current;
      const isTitle = cur.mode === 'title';

      titleStageGroup.visible = isTitle;
      ground.visible = !isTitle;
      railRing.visible = !isTitle;
      podiumGroup.visible = !isTitle;
      if (softboxKey) softboxKey.intensity = isTitle ? 0 : 2.4;
      if (softboxRim) softboxRim.intensity = isTitle ? 0 : 1.65;

      if (isTitle) {
        scene.background = _titleBgColor;
        sceneFog.color.copy(_titleFogColor);
        sceneFog.density = 0.014;
        keyLight.color.set('#ffd9a0');
        keyLight.intensity = 2.65;
        keyLight.position.set(10.5, 6.2, 8.0);
        fillLight.color.set('#93c5fd');
        fillLight.intensity = 0.78;
        rimLight.color.set('#fb923c');
        rimLight.intensity = 1.32;
        rimLight.position.set(-8.5, 4.4, -7.2);
        hemiLight.intensity = 0.74;

        // 6-Horse Competitive Thoroughbred Pack
        const packIndices = [0, 1, 2, 3, 4, 5];
        const lanePositions = [-3.6, -2.05, -0.55, 0.95, 2.45, 3.85];
        const baseXPositions = [3.6, 2.85, 2.1, 0.9, -0.45, -1.95];

        packIndices.forEach((hIdx, idx) => {
          const hDef = HORSES[hIdx % HORSES.length];
          const jDef = JOCKEYS[hIdx % JOCKEYS.length];
          const rig = buildHorseRig(hDef, jDef, idx + 1, maxAniso);
          rig.root.position.set(baseXPositions[idx], 0, lanePositions[idx]);
          scene.add(rig.root);
          titleRunners.push({
            rig,
            phase: (idx * 0.19) % 1,
            laneZ: lanePositions[idx],
            baseX: baseXPositions[idx],
            surgeFreq: 0.42 + idx * 0.09,
            surgePhase: idx * 1.15,
            surgeAmp: 0.85 + (idx % 3) * 0.48,
            weaveAmp: 0.18 + (idx % 2) * 0.09,
            legLength: hDef.morphology.legLength,
            bodyLength: hDef.morphology.bodyLength,
            sprayAccum: idx * 0.04,
          });
        });
      } else {
        scene.background = _studioBgColor;
        sceneFog.color.copy(_studioFogColor);
        sceneFog.density = 0.013;
        keyLight.color.set('#fff5e4');
        keyLight.intensity = 2.35;
        keyLight.position.set(6.5, 9.5, 6.2);
        fillLight.color.set('#bfd9fc');
        fillLight.intensity = 0.84;
        rimLight.color.set('#fde68a');
        rimLight.intensity = 1.24;
        rimLight.position.set(-6.5, 5.2, -6.2);
        hemiLight.intensity = 0.78;
        camera.fov = 42;
        camera.updateProjectionMatrix();

        mainRig = buildHorseRig(cur.horse, cur.jockey, 1, maxAniso, cur.equippedGear);
        mainRig.root.position.set(0, 0.15, 0);
        scene.add(mainRig.root);
      }
    };

    setupShowcaseModels();
    rebuildRigRef.current = setupShowcaseModels;

    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      if (disposed || isContextLost) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl.isContextLost()) {
        isContextLost = true;
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed || isContextLost || gl.isContextLost()) {
          if (sync && gl.isSync(sync)) gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (gl.isSync(sync)) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed || isContextLost) return;
      if (renderer.getContext().isContextLost()) {
        isContextLost = true;
        setContextLost(true);
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      const cur = propsRef.current;

      if (cur.mode === 'title') {
        // Scroll turf, rail posts, and distance markers at ~64 km/h
        const trackScroll = dt * 18.2;
        titleTurfTex.offset.x = (titleTurfTex.offset.x + dt * 2.85) % 1;

        const postSpacing = 2.6;
        const span = POST_PAIRS * postSpacing;
        const postShift = (elapsed * 18.2) % postSpacing;
        for (let i = 0; i < POST_PAIRS; i++) {
          const px = -span * 0.5 + i * postSpacing - postShift;
          _particleDummy.position.set(px, 0.57, -5.6);
          _particleDummy.rotation.set(0, 0, 0);
          _particleDummy.scale.set(1, 1, 1);
          _particleDummy.updateMatrix();
          postInst.setMatrixAt(i, _particleDummy.matrix);

          _particleDummy.position.set(px, 0.57, 5.8);
          _particleDummy.updateMatrix();
          postInst.setMatrixAt(POST_PAIRS + i, _particleDummy.matrix);
        }
        postInst.instanceMatrix.needsUpdate = true;

        for (const dm of distMarkers) {
          dm.x -= trackScroll;
          if (dm.x < -38) dm.x += 78;
          dm.group.position.x = dm.x;
        }

        // Update 6-horse dynamic pack surging and overtaking
        let leadX = -99;
        let packCenterX = 0;
        let packCenterZ = 0;
        for (let i = 0; i < titleRunners.length; i++) {
          const r = titleRunners[i];
          const surgeWave = Math.sin(elapsed * r.surgeFreq + r.surgePhase);
          const secondaryWave = Math.cos(elapsed * 0.27 + r.surgePhase * 1.7) * 0.55;
          const curX = r.baseX + surgeWave * r.surgeAmp + secondaryWave;
          const curZ = r.laneZ + Math.sin(elapsed * 0.55 + r.surgePhase) * r.weaveAmp;
          const surgeDeriv = Math.cos(elapsed * r.surgeFreq + r.surgePhase) * r.surgeAmp * r.surgeFreq;
          const isSurging = surgeDeriv > 0.12;
          const speedKmh = 61.5 + surgeDeriv * 3.8;
          const strideHz = 2.24 + (speedKmh - 60) * 0.045;

          r.phase = (r.phase + dt * strideHz) % 1;
          r.rig.root.position.set(curX, 0, curZ);
          r.rig.root.rotation.y = Math.cos(elapsed * 0.55 + r.surgePhase) * 0.035;

          if (curX > leadX) leadX = curX;
          packCenterX += curX;
          packCenterZ += curZ;

          r.sprayAccum += dt * (isSurging ? 24 : 16);
          if (r.sprayAccum >= 1) {
            r.sprayAccum -= 1;
            spawnTitleSpray(curX, curZ);
          }

          updateHorseRigAnimation(r.rig, {
            animState: isSurging ? 'sprint' : 'cruise',
            stridePhase: r.phase,
            speedKmh,
            curvature: Math.sin(elapsed * 0.55 + r.surgePhase) * 0.008,
            jockeyLean: isSurging ? 0.94 : 0.82,
            jockeyLookYaw: Math.sin(elapsed * 1.1 + i * 2.1) > 0.84 ? (i % 2 === 0 ? 0.35 : -0.35) : 0,
            jockeyCelebrate: 0,
            isWet: false,
            legLength: r.legLength,
            bodyLength: r.bodyLength,
            stamina: Math.max(35, 78 - i * 4),
            accelerationMs2: isSurging ? 1.8 : 0.2,
            elapsedSec: elapsed,
          });
        }

        if (titleRunners.length > 0) {
          packCenterX /= titleRunners.length;
          packCenterZ /= titleRunners.length;
        }

        // Update pooled clods & dust puffs
        for (let i = 0; i < CLOD_COUNT; i++) {
          const p = clodPool[i];
          if (!p.active) {
            _particleDummy.position.set(0, -50, 0);
            _particleDummy.scale.set(0, 0, 0);
            _particleDummy.updateMatrix();
            clodInst.setMatrixAt(i, _particleDummy.matrix);
            continue;
          }
          p.age += dt;
          if (p.age >= p.life || p.y < 0) {
            p.active = false;
            _particleDummy.position.set(0, -50, 0);
            _particleDummy.scale.set(0, 0, 0);
          } else {
            p.vy -= 9.8 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            const fade = Math.max(0.05, 1 - p.age / p.life);
            _particleDummy.position.set(p.x, p.y, p.z);
            _particleDummy.rotation.set(p.age * 8, p.age * 5, 0);
            _particleDummy.scale.setScalar(p.scale * fade);
          }
          _particleDummy.updateMatrix();
          clodInst.setMatrixAt(i, _particleDummy.matrix);
        }
        clodInst.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < DUST_COUNT; i++) {
          const d = dustPool[i];
          if (!d.active) {
            _particleDummy.position.set(0, -50, 0);
            _particleDummy.scale.set(0, 0, 0);
            _particleDummy.updateMatrix();
            dustInst.setMatrixAt(i, _particleDummy.matrix);
            continue;
          }
          d.age += dt;
          if (d.age >= d.life) {
            d.active = false;
            _particleDummy.position.set(0, -50, 0);
            _particleDummy.scale.set(0, 0, 0);
          } else {
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            const t = d.age / d.life;
            const s = d.scale * (0.65 + t * 2.1) * (1 - t * 0.55);
            _particleDummy.position.set(d.x, d.y, d.z);
            _particleDummy.rotation.set(0, t * 1.4, 0);
            _particleDummy.scale.setScalar(Math.max(0.01, s));
          }
          _particleDummy.updateMatrix();
          dustInst.setMatrixAt(i, _particleDummy.matrix);
        }
        dustInst.instanceMatrix.needsUpdate = true;

        // 3-Angle Broadcast Camera Choreography (switches smoothly every ~4.6s)
        const shotIdx = Math.floor(elapsed / 4.6) % 3;
        const focusX = packCenterX * 0.55 + leadX * 0.45;
        let targetFov = 49;
        if (shotIdx === 0) {
          // Low front-3/4 rail pursuit angle
          _camTargetPos.set(
            leadX + 7.2 + Math.sin(elapsed * 0.4) * 0.6,
            1.92 + Math.sin(elapsed * 0.5) * 0.14,
            5.25 + Math.cos(elapsed * 0.35) * 0.45
          );
          _camTargetLook.set(focusX + 0.4, 1.28, packCenterZ * 0.5);
          targetFov = 48;
        } else if (shotIdx === 1) {
          // Tight photo-finish side sprint glide
          _camTargetPos.set(
            focusX + 1.1 + Math.sin(elapsed * 0.5) * 1.2,
            1.65,
            8.4
          );
          _camTargetLook.set(focusX + 0.8, 1.24, packCenterZ * 0.4);
          targetFov = 46;
        } else {
          // Sweeping elevated rear-diagonal chase cam
          _camTargetPos.set(
            packCenterX - 6.8,
            3.35 + Math.sin(elapsed * 0.45) * 0.25,
            5.9
          );
          _camTargetLook.set(leadX + 0.5, 1.32, packCenterZ * 0.35);
          targetFov = 54;
        }

        if (elapsed < 0.08) {
          camera.position.copy(_camTargetPos);
        } else {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 3.2, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 3.2, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 3.2, dt);
        }
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 2.8, dt);
        camera.updateProjectionMatrix();
        camera.lookAt(_camTargetLook);
      } else if (mainRig) {
        if (cur.autoRotate && !draggingRef.current) {
          yawOffsetRef.current += dt * (cur.mode === 'hub' ? 0.2 : 0.26);
        }

        const isBouncing = tapBounceRef.current > 0;
        let bounceProgress = 0;
        if (isBouncing) {
          tapBounceRef.current = Math.max(0, tapBounceRef.current - dt);
          bounceProgress = 1 - tapBounceRef.current / 0.85;
          const hopY = Math.max(0, Math.sin(bounceProgress * Math.PI) * 0.34);
          mainRig.root.position.set(0, 0.15 + hopY, 0);
          mainRig.root.rotation.z = Math.sin(bounceProgress * Math.PI * 2) * 0.04;
        } else {
          mainRig.root.position.set(0, 0.15, 0);
          mainRig.root.rotation.z = 0;
        }

        updateHorseRigAnimation(mainRig, {
          animState: isBouncing ? 'cruise' : 'gate_wait',
          stridePhase: isBouncing ? (bounceProgress * 1.45) % 1 : (elapsed * 0.4) % 1,
          speedKmh: isBouncing ? 26 : 0,
          curvature: 0,
          jockeyLean: isBouncing ? 0.46 : 0.2,
          jockeyLookYaw: 0,
          jockeyCelebrate: isBouncing && bounceProgress < 0.75 ? 1 : 0,
          isWet: false,
          legLength: cur.horse.morphology.legLength,
          bodyLength: cur.horse.morphology.bodyLength,
          stamina: cur.mode === 'horse' ? 68 : 82,
          accelerationMs2: isBouncing ? 1.4 : 0,
          elapsedSec: elapsed,
        });

        const vw = container.clientWidth || window.innerWidth;
        const vh = container.clientHeight || window.innerHeight;
        const aspect = vw / Math.max(1, vh);
        const isCompactPortrait = aspect < 1.05;

        const baseDist =
          cur.mode === 'jockey'
            ? isCompactPortrait
              ? 3.45
              : 3.1
            : cur.mode === 'hub'
              ? isCompactPortrait
                ? 5.35
                : 4.8
              : isCompactPortrait
                ? 5.45
                : 4.75;
        const dist = baseDist * zoomOffsetRef.current;
        const focusY = cur.mode === 'jockey' ? 1.88 : 1.32;
        const lookAtY =
          cur.mode === 'hub'
            ? focusY - (isCompactPortrait ? 0.32 : 0.16)
            : cur.mode === 'horse' || cur.mode === 'jockey' || cur.mode === 'stable'
              ? focusY - (isCompactPortrait ? 0.34 : 0.2)
              : focusY;
        const yaw = yawOffsetRef.current;
        const pitch = pitchOffsetRef.current;

        camera.position.set(
          Math.cos(yaw) * Math.cos(pitch) * dist,
          focusY + Math.sin(pitch) * dist,
          Math.sin(yaw) * Math.cos(pitch) * dist
        );
        camera.lookAt(0, lookAtY, 0);
      }

      if (disposed || isContextLost || renderer.getContext().isContextLost()) {
        isContextLost = true;
        return;
      }
      mainRig?.updateLod?.(camera);
      for (let i = 0; i < titleRunners.length; i++) {
        titleRunners[i].rig.updateLod?.(camera);
      }
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    let orientationTimerA = 0;
    let orientationTimerB = 0;
    const onResize = () => {
      if (!container) return;
      const nw = container.clientWidth || window.innerWidth;
      const nh = container.clientHeight || window.innerHeight;
      camera.aspect = nw / Math.max(1, nh);
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    const onOrientationChange = () => {
      onResize();
      window.clearTimeout(orientationTimerA);
      window.clearTimeout(orientationTimerB);
      orientationTimerA = window.setTimeout(onResize, 120);
      orientationTimerB = window.setTimeout(onResize, 300);
    };
    const screenOrient = typeof screen !== 'undefined' ? screen.orientation : undefined;
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrientationChange);
    screenOrient?.addEventListener?.('change', onOrientationChange);
    window.visualViewport?.addEventListener('resize', onOrientationChange);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.clearTimeout(orientationTimerA);
      window.clearTimeout(orientationTimerB);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientationChange);
      screenOrient?.removeEventListener?.('change', onOrientationChange);
      window.visualViewport?.removeEventListener('resize', onOrientationChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (mainRig) mainRig.dispose();
      while (titleRunners.length > 0) titleRunners.pop()!.rig.dispose();
      turfTex.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      ringGeo.dispose();
      railMat.dispose();
      podiumGeo.dispose();
      podiumMat.dispose();
      podiumTopGeo.dispose();
      podiumTopMat.dispose();
      podiumTrimGeo.dispose();
      podiumTrimMat.dispose();
      podiumInnerRingGeo.dispose();
      podiumInnerRingMat.dispose();
      softboxKey?.dispose();
      softboxRim?.dispose();
      titleTurfTex.dispose();
      titleTrackGeo.dispose();
      titleTrackMat.dispose();
      infieldGeo.dispose();
      infieldMat.dispose();
      railBarGeo.dispose();
      whiteRailMat.dispose();
      postGeo.dispose();
      postInst.dispose();
      standGeo.dispose();
      standMat.dispose();
      roofGeo.dispose();
      roofMat.dispose();
      floodGeo.dispose();
      floodMat.dispose();
      distPoleGeo.dispose();
      distPoleMat.dispose();
      distTopGeo.dispose();
      distTopMat.dispose();
      clodGeo.dispose();
      clodMat.dispose();
      clodInst.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      dustInst.dispose();
      envTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (mode === 'title') return;
    draggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    pointerDownStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current || mode === 'title') return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    yawOffsetRef.current += dx * 0.008;
    pitchOffsetRef.current = THREE.MathUtils.clamp(pitchOffsetRef.current + dy * 0.005, 0.02, 0.72);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (draggingRef.current && mode !== 'title') {
      const moved = Math.hypot(
        e.clientX - pointerDownStartRef.current.x,
        e.clientY - pointerDownStartRef.current.y
      );
      if (moved < 10) {
        tapBounceRef.current = 0.85;
        propsRef.current.onHorseTap?.();
      }
    }
    draggingRef.current = false;
  };

  const handlePointerLeave = () => {
    draggingRef.current = false;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (mode === 'title') return;
    zoomOffsetRef.current = THREE.MathUtils.clamp(zoomOffsetRef.current + e.deltaY * 0.0008, 0.72, 1.45);
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onWheel={handleWheel}
      className="relative w-full h-full cursor-grab active:cursor-grabbing touch-none bg-[#5690dc]"
    >
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#5690dc] text-sm font-bold text-white">
          3D Sahne Yeniden Başlatılıyor...
        </div>
      )}
    </div>
  );
};

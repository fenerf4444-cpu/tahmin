import * as THREE from 'three';

export function createSaddleClothTexture(
  numberText: string,
  accentHex: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 234, 234);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 142px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberText, 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createJockeySilkTexture(
  pattern: number,
  primary: string,
  secondary: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = secondary;
  if (pattern === 0) {
    ctx.beginPath();
    ctx.moveTo(-40, 220);
    ctx.lineTo(220, -40);
    ctx.lineTo(296, 36);
    ctx.lineTo(36, 296);
    ctx.closePath();
    ctx.fill();
  } else if (pattern === 1) {
    for (let y = 32; y < 256; y += 64) {
      ctx.fillRect(0, y, 256, 28);
    }
  } else if (pattern === 2) {
    ctx.fillRect(128, 0, 128, 256);
  } else {
    ctx.beginPath();
    ctx.moveTo(128, 24);
    ctx.lineTo(224, 128);
    ctx.lineTo(128, 232);
    ctx.lineTo(32, 128);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

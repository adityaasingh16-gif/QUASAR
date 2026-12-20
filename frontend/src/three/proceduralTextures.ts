import * as THREE from 'three';
import {
  CAMPUS_ROOMS,
  CATEGORY_META,
  FLOORS,
  FloorNumber,
  VERTICAL_CORES,
} from '../data/campusData';

/**
 * Generates procedural architectural textures for both Architectural Reality Mode
 * and Futuristic Digital Twin Mode (Zero external 404 assets).
 */

export function createCampusGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(30, 41, 59, 0.55)');
  grad.addColorStop(0.65, 'rgba(15, 23, 42, 0.25)');
  grad.addColorStop(1, 'rgba(7, 10, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createRealityGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Realistic urban campus paving / stone plaza base
  ctx.fillStyle = '#4B5563';
  ctx.fillRect(0, 0, size, size);

  // Subtle paver tile seams
  ctx.strokeStyle = 'rgba(31, 41, 55, 0.26)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Driveway / entrance road band along south side
  ctx.fillStyle = '#374151';
  ctx.fillRect(0, 740, size, 140);
  ctx.strokeStyle = 'rgba(243, 244, 246, 0.35)';
  ctx.setLineDash([22, 18]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 810);
  ctx.lineTo(size, 810);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createRealityFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm vitrified ceramic / stone college floor tile
  ctx.fillStyle = '#D6D1C7';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(120, 113, 108, 0.25)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 6);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createFloorPlateTexture(
  floor: FloorNumber,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 1024;
  const h = 716;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0D131F';
  ctx.fillRect(0, 0, w, h);

  const sx = w / 1000;
  const sy = h / 700;
  const floorMeta = FLOORS[floor];

  // Fill irregular A-Wing + B-Wing polygon slab
  ctx.save();
  ctx.beginPath();
  floorMeta.footprintPolygon.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x * sx, pt.y * sy);
    else ctx.lineTo(pt.x * sx, pt.y * sy);
  });
  ctx.closePath();
  ctx.fillStyle = '#151E2E';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.clip();

  // Subtle tile grid inside building footprint
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Corridors
  for (const c of floorMeta.corridors) {
    ctx.fillStyle = 'rgba(30, 41, 59, 0.8)';
    ctx.fillRect(c.x * sx, c.y * sy, c.w * sx, c.h * sy);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(c.x * sx, c.y * sy, c.w * sx, c.h * sy);
  }

  // Rooms
  const rooms = CAMPUS_ROOMS.filter((r) => r.floor === floor);
  for (const r of rooms) {
    const meta = CATEGORY_META[r.category];
    const rx = r.rect2D.x * sx;
    const ry = r.rect2D.y * sy;
    const rw = r.rect2D.w * sx;
    const rh = r.rect2D.h * sy;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = meta.color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.globalAlpha = 1;

    ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.code, rx + rw / 2, ry + rh / 2);
  }

  // Vertical cores
  for (const core of VERTICAL_CORES) {
    const cx = core.x2D * sx;
    const cy = core.y2D * sy;
    ctx.fillStyle = core.type === 'lift' ? 'rgba(249, 115, 22, 0.28)' : 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(cx - 18, cy - 18, 36, 36);
    ctx.strokeStyle = core.type === 'lift' ? '#F97316' : '#38BDF8';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 18, cy - 18, 36, 36);
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
  grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createParticleSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.5)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

import {
  ARENA_HEX_SIDE,
  ARENA_LOGICAL_SIZE,
  canvasLogicalPoint,
  cartToCube,
  cubeToCart,
  hexDistance,
  hitRadiusForCanvas,
  neighborHex,
  printedMapHexes,
} from './arenaGeometry.js';
import {
  combatFrontage,
  droppedItemVisual,
  hexHoverLabel,
  tokenState,
} from './visualMap.js';

const HEXES = printedMapHexes(6);
const TOKEN_SCALE = 1.02;

const tokenScale = () => TOKEN_SCALE;

const mapFrame = () => {
  const points = HEXES.flatMap((hex) => {
    const [x, y] = cubeToCart(hex);
    return [
      [x + ARENA_HEX_SIDE, y],
      [x - ARENA_HEX_SIDE, y],
      [x, y + ARENA_HEX_SIDE],
      [x, y - ARENA_HEX_SIDE],
    ];
  });
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radius = Math.max(...points.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  return {cx, cy, radius};
};

const MAP_FRAME = mapFrame();
const SAND = {
  light: '#f3e2c0',
  mid: '#e4c99a',
  deep: '#c9a36e',
  wall: '#8a6840',
  wallDark: '#5c4328',
  line: '#7a5a32',
  grain: 'rgba(92, 64, 32, 0.08)',
};

let hoverHex = null;
let showCoords = false;
let renderCssScale = 1;

const readableFont = (cssPx, minimumLogical = 10) =>
  Math.max(minimumLogical, Math.round(cssPx / Math.max(renderCssScale, 0.35)));

export const setArenaHoverHex = (hex) => {
  hoverHex = hex;
};

export const setArenaShowCoords = (visible) => {
  showCoords = Boolean(visible);
};

export const arenaShowCoords = () => showCoords;

const prepareContext = (canvas) => {
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.round(rect.width || ARENA_LOGICAL_SIZE));
  const cssHeight = Math.max(1, Math.round(rect.height || ARENA_LOGICAL_SIZE));
  renderCssScale = cssWidth / ARENA_LOGICAL_SIZE;
  const pixelWidth = Math.round(cssWidth * dpr);
  const pixelHeight = Math.round(cssHeight * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(
    (dpr * cssWidth) / ARENA_LOGICAL_SIZE,
    0,
    0,
    (dpr * cssHeight) / ARENA_LOGICAL_SIZE,
    0,
    0,
  );
  ctx.imageSmoothingEnabled = true;
  return ctx;
};

const hexPath = (ctx, x, y, side = ARENA_HEX_SIDE) => {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i;
    const px = x + side * Math.cos(angle);
    const py = y + side * Math.sin(angle);
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
};

const fillSand = (ctx) => {
  const gradient = ctx.createRadialGradient(
    MAP_FRAME.cx,
    MAP_FRAME.cy - 18,
    40,
    MAP_FRAME.cx,
    MAP_FRAME.cy,
    MAP_FRAME.radius + 70,
  );
  gradient.addColorStop(0, '#f6e7c8');
  gradient.addColorStop(0.55, SAND.mid);
  gradient.addColorStop(1, '#b8894e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, ARENA_LOGICAL_SIZE, ARENA_LOGICAL_SIZE);

  ctx.save();
  ctx.beginPath();
  ctx.arc(MAP_FRAME.cx, MAP_FRAME.cy, MAP_FRAME.radius + 28, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 520; i += 1) {
    const seed = (i * 1103515245 + 12345) >>> 0;
    const x = seed % ARENA_LOGICAL_SIZE;
    const y = ((seed / 17) >>> 0) % ARENA_LOGICAL_SIZE;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 244, 220, 0.18)' : SAND.grain;
    ctx.fillRect(x, y, 1.2, 1.2);
  }
  ctx.restore();
};

const drawAmphitheater = (ctx) => {
  const {cx, cy, radius} = MAP_FRAME;
  const inner = radius + 8;
  const outer = Math.min(inner + 26, Math.min(cx, cy, ARENA_LOGICAL_SIZE - cx, ARENA_LOGICAL_SIZE - cy) - 3);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, outer, 0, Math.PI * 2);
  ctx.arc(cx, cy, inner, 0, Math.PI * 2, true);
  ctx.fillStyle = SAND.wallDark;
  ctx.fill('evenodd');

  ctx.beginPath();
  ctx.arc(cx, cy, outer - 6, 0, Math.PI * 2);
  ctx.strokeStyle = '#d7b27a';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, inner + 6, 0, Math.PI * 2);
  ctx.strokeStyle = SAND.wall;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.restore();
};

const drawHexes = (ctx) => {
  HEXES.forEach((hex) => {
    const [x, y] = cubeToCart(hex);
    hexPath(ctx, x, y, ARENA_HEX_SIDE - 0.6);
    ctx.fillStyle = hexDistance(hex) % 2 === 0 ? 'rgba(255, 244, 220, 0.28)' : 'rgba(214, 176, 116, 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(92, 64, 32, 0.55)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
  });
};

const drawHexFill = (ctx, hex, fill, stroke) => {
  if (!hex || hexDistance(hex) > 6) {
    return;
  }
  const [x, y] = cubeToCart(hex);
  hexPath(ctx, x, y, ARENA_HEX_SIDE - 1.4);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
};

const drawOverlays = (ctx, overlays = {}) => {
  const selected = overlays.selected;
  if (selected?.position) {
    const frontage = combatFrontage(selected.facing ?? 0);
    frontage.rear.forEach((direction) => {
      drawHexFill(ctx, neighborHex(selected.position, direction), 'rgba(70, 90, 120, 0.22)');
    });
    frontage.flank.forEach((direction) => {
      drawHexFill(ctx, neighborHex(selected.position, direction), 'rgba(196, 140, 48, 0.24)');
    });
    frontage.front.forEach((direction) => {
      drawHexFill(ctx, neighborHex(selected.position, direction), 'rgba(139, 30, 30, 0.26)', 'rgba(139, 30, 30, 0.7)');
    });
    drawHexFill(ctx, selected.position, 'rgba(196, 163, 90, 0.16)', selected.color ?? '#8b1e1e');
  }

  (overlays.path ?? []).forEach((hex, index) => {
    drawHexFill(
      ctx,
      hex,
      index === 0 ? 'rgba(196, 163, 90, 0.22)' : 'rgba(232, 196, 74, 0.55)',
      '#8b1e1e',
    );
  });

  if (hoverHex) {
    drawHexFill(ctx, hoverHex, 'rgba(255, 255, 255, 0.12)', '#5c4328');
  }
};

const hexKey = (hex) => `${hex.q},${hex.r},${hex.s}`;

const drawCoords = (ctx, occupiedKeys = new Set(), focusHexes = []) => {
  if (!showCoords && !hoverHex) {
    return;
  }
  const compact = renderCssScale < 0.72;
  const focusKeys = new Set(focusHexes.filter(Boolean).map(hexKey));
  ctx.save();
  ctx.font = `${readableFont(compact ? 10 : 11, 11)}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  HEXES.forEach((hex) => {
    const hovered = hoverHex && hoverHex.q === hex.q && hoverHex.r === hex.r && hoverHex.s === hex.s;
    const key = hexKey(hex);
    if (!hovered && !showCoords) {
      return;
    }
    if (compact && showCoords && !hovered && !focusKeys.has(key)) {
      return;
    }
    if (occupiedKeys.has(key) && !hovered) {
      return;
    }
    const [x, y] = cubeToCart(hex);
    ctx.fillStyle = hovered ? '#2a2118' : 'rgba(42, 33, 24, 0.62)';
    ctx.fillText(hexHoverLabel(hex, {compact}), x, y - ARENA_HEX_SIDE * 0.58);
  });
  ctx.restore();
};

const drawWeapon = (ctx, kind, scale) => {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'trident' || kind === 'spear') {
    ctx.strokeStyle = '#6b4a28';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.moveTo(0, 7 * scale);
    ctx.lineTo(0, -11 * scale);
    ctx.stroke();
    ctx.fillStyle = '#d9dde3';
    ctx.beginPath();
    if (kind === 'trident') {
      ctx.moveTo(-3.4 * scale, -8 * scale);
      ctx.lineTo(-3.4 * scale, -13 * scale);
      ctx.lineTo(-2.2 * scale, -13 * scale);
      ctx.lineTo(-2.2 * scale, -9.2 * scale);
      ctx.lineTo(0, -14.5 * scale);
      ctx.lineTo(2.2 * scale, -9.2 * scale);
      ctx.lineTo(2.2 * scale, -13 * scale);
      ctx.lineTo(3.4 * scale, -13 * scale);
      ctx.lineTo(3.4 * scale, -8 * scale);
      ctx.closePath();
    } else {
      ctx.moveTo(0, -15 * scale);
      ctx.lineTo(2.4 * scale, -9 * scale);
      ctx.lineTo(-2.4 * scale, -9 * scale);
      ctx.closePath();
    }
    ctx.fill();
  } else {
    ctx.fillStyle = '#cfd5dc';
    ctx.strokeStyle = '#5c4328';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -13 * scale);
    ctx.lineTo(2.1 * scale, -3 * scale);
    ctx.lineTo(1.2 * scale, 4 * scale);
    ctx.lineTo(-1.2 * scale, 4 * scale);
    ctx.lineTo(-2.1 * scale, -3 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8a6232';
    ctx.fillRect(-2.6 * scale, 4 * scale, 5.2 * scale, 1.6 * scale);
    ctx.fillStyle = '#c4a35a';
    ctx.fillRect(-0.7 * scale, 5.4 * scale, 1.4 * scale, 3.2 * scale);
  }
  ctx.restore();
};

const drawShield = (ctx, shield, scale) => {
  const radiusX = (shield.size === 'small' ? 5.2 : 7.1) * scale;
  const radiusY = (shield.size === 'small' ? 6.4 : 8.4) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fillStyle = shield.ruined ? '#8a8174' : '#c4a35a';
  ctx.fill();
  ctx.strokeStyle = '#5c4328';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, radiusX * 0.45, radiusY * 0.45, 0, 0, Math.PI * 2);
  ctx.fillStyle = shield.ruined ? '#5c564c' : '#8b1e1e';
  ctx.fill();
  if (shield.ruined) {
    ctx.strokeStyle = '#2a2118';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-radiusX * 0.6, -radiusY * 0.4);
    ctx.lineTo(radiusX * 0.2, radiusY * 0.1);
    ctx.lineTo(-radiusX * 0.1, radiusY * 0.55);
    ctx.stroke();
  }
  ctx.restore();
};

const drawDroppedItem = (ctx, item, state = {}) => {
  if (!item.position) {
    return;
  }
  const owner = (state.gladiators ?? []).find((gladiator) => gladiator.id === item.ownerId) ?? null;
  const visual = droppedItemVisual(item, owner);
  const occupied = (state.gladiators ?? []).some((gladiator) =>
    gladiator.position
    && gladiator.position.q === item.position.q
    && gladiator.position.r === item.position.r
    && gladiator.position.s === item.position.s,
  );
  const [x, y] = cubeToCart(item.position);
  const offset = occupied ? ARENA_HEX_SIDE * 0.38 : 0;
  ctx.save();
  ctx.translate(x + offset, y + offset);
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(251, 246, 236, 0.88)';
  ctx.fill();
  ctx.strokeStyle = '#5c4328';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.shadowColor = 'rgba(42, 33, 24, 0.28)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  if (visual.kind === 'shield') {
    drawShield(ctx, {size: visual.shieldSize, ruined: visual.ruined}, 1.15);
  } else if (visual.kind === 'net') {
    ctx.strokeStyle = '#5c4328';
    ctx.lineWidth = 1.4;
    for (let i = -6; i <= 6; i += 3) {
      ctx.beginPath();
      ctx.moveTo(i, -7);
      ctx.lineTo(i, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-7, i);
      ctx.lineTo(7, i);
      ctx.stroke();
    }
  } else {
    ctx.rotate(-Math.PI / 5);
    drawWeapon(ctx, visual.weaponKind, 1.15);
  }
  ctx.restore();
};

const drawBadge = (ctx, token, x, y) => {
  const postureTag = token.posture === 'kneeling' ? ' KN' : token.posture === 'prone' ? ' PR' : token.posture === 'unconscious' || token.posture === 'dead' ? ' KO' : '';
  const label = `${token.initials} CF ${token.cf}${postureTag}`;
  ctx.save();
  const fontSize = readableFont(12, 11);
  ctx.font = `bold ${fontSize}px Helvetica, Arial, sans-serif`;
  const width = Math.max(38, ctx.measureText(label).width + 10);
  const badgeHeight = Math.max(14, fontSize + 6);
  const southish = token.facing === 2 || token.facing === 3 || token.facing === 4;
  const badgeY = southish ? y - ARENA_HEX_SIDE * 1.12 : y + ARENA_HEX_SIDE * 1.05;
  ctx.fillStyle = 'rgba(251, 246, 236, 0.94)';
  ctx.strokeStyle = token.palette.fill;
  ctx.lineWidth = 1.4;
  roundRect(ctx, x - width / 2, badgeY - badgeHeight / 2, width, badgeHeight, badgeHeight / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a2118';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, badgeY);
  ctx.restore();
};

const roundRect = (ctx, x, y, width, height, radius) => {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
};

const drawStunHalo = (ctx, scale) => {
  ctx.save();
  ctx.strokeStyle = '#e0a825';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 16 * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f0c14a';
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 4.4 : 1.9;
    const px = Math.cos(angle) * radius;
    const py = -18 * scale + Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

const drawCross = (ctx, scale) => {
  ctx.save();
  ctx.strokeStyle = 'rgba(42, 33, 24, 0.8)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-8 * scale, -8 * scale);
  ctx.lineTo(8 * scale, 8 * scale);
  ctx.moveTo(8 * scale, -8 * scale);
  ctx.lineTo(-8 * scale, 8 * scale);
  ctx.stroke();
  ctx.restore();
};

const drawGladiatorToken = (ctx, gladiator, index, selected) => {
  if (!gladiator.position || gladiator.leftArena) {
    return;
  }
  const token = tokenState(gladiator, index);
  const [x, y] = cubeToCart(gladiator.position);
  const scale = (token.posture === 'kneeling' ? 0.72 : token.posture === 'prone' ? 0.95 : 1) * tokenScale();
  const bodyLength = token.posture === 'prone' ? 18 : token.posture === 'kneeling' ? 8 : 12;

  ctx.save();
  ctx.translate(x, y + (token.posture === 'kneeling' ? 3 : 0));
  ctx.globalAlpha = token.dimmed ? 0.55 : 1;
  ctx.shadowColor = token.palette.shadow;
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  if (token.posture === 'kneeling') {
    ctx.beginPath();
    ctx.arc(0, 3, 12, 0, Math.PI * 2);
    ctx.strokeStyle = token.palette.accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = token.palette.fill;
    ctx.beginPath();
    ctx.ellipse(-5, 8, 3.2, 2.2, 0.4, 0, Math.PI * 2);
    ctx.ellipse(5, 8, 3.2, 2.2, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.rotate(token.facingAngle + Math.PI / 2);
  if (token.posture === 'prone') {
    ctx.rotate(Math.PI / 2);
  }

  ctx.beginPath();
  ctx.ellipse(1.5, 2.2, 8.5 * scale, bodyLength * 0.72 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(42, 33, 24, 0.18)';
  ctx.shadowColor = 'transparent';
  ctx.fill();

  ctx.shadowColor = token.palette.shadow;
  ctx.beginPath();
  ctx.ellipse(0, 1.5 * scale, 7.4 * scale, bodyLength * 0.62 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = token.palette.fill;
  ctx.fill();
  ctx.lineWidth = selected ? 2.2 : 1.2;
  ctx.strokeStyle = selected ? token.palette.accent : '#2a2118';
  ctx.stroke();
  if (token.teamId) {
    ctx.beginPath();
    ctx.ellipse(0, 1.5 * scale, 10.2 * scale, (bodyLength * 0.62 + 3) * scale, 0, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = token.teamId === 'A' ? '#f4c430' : '#3ec6e0';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(-6.2 * scale, 1.2 * scale, 2.5 * scale, 3.4 * scale, 0.2, 0, Math.PI * 2);
  ctx.ellipse(6.2 * scale, 1.2 * scale, 2.5 * scale, 3.4 * scale, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = token.palette.fill;
  ctx.fill();

  if (token.shield.held) {
    ctx.save();
    ctx.translate(-8.6 * scale, 1.4 * scale);
    drawShield(ctx, token.shield, scale * (token.shield.size === 'small' ? 0.9 : 1));
    ctx.restore();
  }

  if (token.weapon.held) {
    ctx.save();
    ctx.translate(8.4 * scale, 0.4 * scale);
    drawWeapon(ctx, token.weapon.kind, scale);
    ctx.restore();
  }

  if (token.netHeld) {
    ctx.save();
    ctx.translate(-7.4 * scale, 6.2 * scale);
    ctx.strokeStyle = '#5c4328';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.4 * scale, 3.2 * scale, 0.3, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = -3; i <= 3; i += 2) {
      ctx.beginPath();
      ctx.moveTo(i * scale, -2.6 * scale);
      ctx.lineTo(i * scale, 2.6 * scale);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-3.6 * scale, i * 0.7 * scale);
      ctx.lineTo(3.6 * scale, i * 0.7 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (token.ensnared) {
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 67, 40, 0.9)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 0.4 * scale, 11.5 * scale, 13.5 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = -8; i <= 8; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i * scale, -12 * scale);
      ctx.lineTo(i * scale, 12 * scale);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-10 * scale, i * scale);
      ctx.lineTo(10 * scale, i * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(0, -bodyLength * 0.55 * scale, 4.3 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#d8c3a0';
  ctx.fill();
  ctx.strokeStyle = '#2a2118';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -bodyLength * 0.55 * scale - 7.4 * scale);
  ctx.lineTo(2.6 * scale, -bodyLength * 0.55 * scale - 2.2 * scale);
  ctx.lineTo(-2.6 * scale, -bodyLength * 0.55 * scale - 2.2 * scale);
  ctx.closePath();
  ctx.fillStyle = token.palette.accent;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, -bodyLength * 0.55 * scale - 11.5 * scale);
  ctx.lineTo(3.4 * scale, -bodyLength * 0.55 * scale - 6.2 * scale);
  ctx.lineTo(-3.4 * scale, -bodyLength * 0.55 * scale - 6.2 * scale);
  ctx.closePath();
  ctx.fillStyle = selected ? '#fff4cc' : token.palette.accent;
  ctx.fill();
  ctx.strokeStyle = '#2a2118';
  ctx.stroke();

  if (token.stunned) {
    drawStunHalo(ctx, scale);
  }
  if (token.crossed) {
    drawCross(ctx, scale);
  }
  ctx.restore();

  if (selected) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, ARENA_HEX_SIDE * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = token.palette.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  drawBadge(ctx, token, x, y);
};

export const clearArena = (canvas) => {
  const ctx = prepareContext(canvas);
  ctx.clearRect(0, 0, ARENA_LOGICAL_SIZE, ARENA_LOGICAL_SIZE);
};

export const renderArenaCanvas = (canvas, state, selectedIndex, overlays = {}) => {
  const ctx = prepareContext(canvas);
  ctx.clearRect(0, 0, ARENA_LOGICAL_SIZE, ARENA_LOGICAL_SIZE);
  fillSand(ctx);
  drawAmphitheater(ctx);
  drawHexes(ctx);
  drawOverlays(ctx, {
    ...overlays,
    selected: state.gladiators?.[selectedIndex]
      ? {
        ...state.gladiators[selectedIndex],
        color: tokenState(state.gladiators[selectedIndex], selectedIndex).palette.fill,
      }
      : null,
  });
  const occupiedKeys = new Set(
    (state.gladiators ?? [])
      .filter((gladiator) => gladiator.position)
      .map((gladiator) => `${gladiator.position.q},${gladiator.position.r},${gladiator.position.s}`),
  );
  const selected = state.gladiators?.[selectedIndex];
  const focusHexes = selected?.position
    ? [selected.position, ...[0, 1, 2, 3, 4, 5].map((direction) => neighborHex(selected.position, direction))]
    : [];
  drawCoords(ctx, occupiedKeys, focusHexes);
  (state.droppedItems ?? []).forEach((item) => drawDroppedItem(ctx, item, state));
  (state.gladiators ?? []).forEach((gladiator, index) => {
    drawGladiatorToken(ctx, gladiator, index, index === selectedIndex);
  });
};

export const hexAtCanvasPoint = (canvas, clientX, clientY) => {
  const [x, y] = canvasLogicalPoint(canvas, clientX, clientY);
  const hex = cartToCube(x, y);
  return hexDistance(hex) <= 6 ? hex : null;
};

export const gladiatorAtCanvasPoint = (canvas, gladiators, clientX, clientY) => {
  const [x, y] = canvasLogicalPoint(canvas, clientX, clientY);
  const radius = hitRadiusForCanvas(canvas);
  let nearest = null;
  let nearestDistance = radius;

  (gladiators ?? []).forEach((gladiator, index) => {
    if (!gladiator.position) {
      return;
    }
    const [gx, gy] = cubeToCart(gladiator.position);
    const distance = Math.hypot(gx - x, gy - y);
    if (distance <= nearestDistance) {
      nearestDistance = distance;
      nearest = index;
    }
  });

  return nearest;
};

const size = 700
const side = size / 25;
const angle = 2 * Math.PI / 6;
const center = [size / 2 - side, size / 2 - side / 4];

const dirAngle = 60 * (Math.PI / 180)
const halfAngle = dirAngle / 2;

// Draw Grid
function drawHexagon(x, y) {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  ctx.beginPath();
  for (var i = 0; i < 6; i++) {
    ctx.lineTo(x + side * Math.cos(angle * i), y + side * Math.sin(angle * i));
  }
  ctx.closePath();
  ctx.stroke();
}

export const drawGrid = () => {
  for (let y = side; y + side * Math.sin(angle) < size; y += side * Math.sin(angle)) {
    for (let x = side, j = 0; x + side * (1 + Math.cos(angle)) < size; x += side * (1 + Math.cos(angle)), y += (-1) ** j++ * side * Math.sin(angle)) {
      drawHexagon(x, y);
    }
  }
}

export const cubeToCart = (cube) => {
  const x = 3 / 2 * side * cube.q + center[0];
  const y = Math.sqrt(3) * side * (cube.q / 2 + cube.r) + center[1];

  return [x, y]
}

const canvasPointFromEvent = (clientX, clientY) => {
  const canvas = document.getElementById('canvas');
  const rect = canvas.getBoundingClientRect();
  return [
    (clientX - rect.left) * (canvas.width / rect.width),
    (clientY - rect.top) * (canvas.height / rect.height),
  ];
};

export const gladiatorAtCanvasPoint = (gladiators, clientX, clientY) => {
  const [x, y] = canvasPointFromEvent(clientX, clientY);
  let nearest = null;
  let nearestDistance = side * 0.7;

  gladiators.forEach((gladiator, index) => {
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

// Draw Gladiator on grid
export const drawGladiator = (gladiator, coord, dir, options = {}) => {
  const [x, y] = cubeToCart(coord);

  drawPos(x, y, options);
  drawNumber(gladiator, x, y, options.color);
  if (options.posture !== 'prone') {
    drawDirection(x, y, dir, options.color);
  }
  drawStatusMarks(x, y, options);
}

const drawNumber = (gladiator, x, y, color) => {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = color || '#222';
  ctx.font = `${side/1.5}px Georgia`;
  ctx.fillText(gladiator, x - side/5, y + side/9);
  ctx.fillStyle = '#222';
}

const drawStatusMarks = (x, y, options = {}) => {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  if (options.stun) {
    ctx.fillStyle = '#8b1e1e';
    ctx.font = `${Math.max(10, side / 3)}px Georgia`;
    ctx.fillText(`S${options.stun}`, x + side / 3, y - side / 3);
  }
  if (options.posture === 'kneeling' || options.posture === 'prone' || options.conscious === false) {
    ctx.fillStyle = '#2a2118';
    ctx.font = `${Math.max(9, side / 3.4)}px Georgia`;
    const label = options.conscious === false ? 'KO' : (options.posture === 'prone' ? 'PR' : 'KN');
    ctx.fillText(label, x - side / 2, y + side / 2);
  }
};

const drawPos = (x, y, options = {}) => {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  ctx.beginPath();
  if (options.posture === 'prone') {
    ctx.ellipse(x, y, side / 1.6, side / 3.2, 0, 0, 2 * Math.PI);
  } else if (options.posture === 'kneeling') {
    ctx.arc(x, y, side / 2.4, 0, 2 * Math.PI);
  } else {
    ctx.arc(x, y, side / 2, 0, 2 * Math.PI);
  }
  if (options.selected) {
    ctx.fillStyle = 'rgba(196, 163, 90, 0.28)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = options.color || '#8b1e1e';
  } else {
    ctx.lineWidth = 1;
    ctx.strokeStyle = options.color || '#222';
  }
  ctx.stroke();
  ctx.closePath();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#222';
}

const drawDirection = (x, y, dir, color) => {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  const dirAngle = angle * (dir - 1) - halfAngle;

  ctx.beginPath();
  ctx.strokeStyle = color || '#222';
  ctx.lineTo(x + side / 2 * Math.cos(dirAngle), y + side / 2 * Math.sin(dirAngle));
  ctx.lineTo(x + side * Math.cos(dirAngle), y + (side - side / 8) * Math.sin(dirAngle));
  ctx.stroke();
  ctx.closePath();
  ctx.strokeStyle = '#222';
}

// Clear map for redraw
export const clear = () => {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

'use strict';

const el = {
  root: document.querySelector('#screenshot-root'),
  marquee: document.querySelector('#screenshot-marquee'),
  hint: document.querySelector('#screenshot-hint'),
};

let start = null;

function toScreenPoint(clientX, clientY) {
  return {
    x: window.screenX + clientX,
    y: window.screenY + clientY,
  };
}

el.root.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  start = { x: event.clientX, y: event.clientY };
  el.marquee.hidden = false;
  updateMarquee(event.clientX, event.clientY);
});

el.root.addEventListener('pointermove', (event) => {
  if (!start) return;
  updateMarquee(event.clientX, event.clientY);
});

el.root.addEventListener('pointerup', (event) => {
  if (!start || event.button !== 0) return;
  const rect = normalizeRect({ x: event.clientX, y: event.clientY });
  start = null;
  el.marquee.hidden = true;
  if (rect.width < 8 || rect.height < 8) return;
  const topLeft = toScreenPoint(rect.x, rect.y);
  el.hint.textContent = '正在识别并翻译…';
  window.screenshot.capture({
    x: topLeft.x,
    y: topLeft.y,
    width: rect.width,
    height: rect.height,
  });
});

function updateMarquee(clientX, clientY) {
  const rect = normalizeRect({ x: clientX, y: clientY });
  el.marquee.style.left = `${rect.x}px`;
  el.marquee.style.top = `${rect.y}px`;
  el.marquee.style.width = `${rect.width}px`;
  el.marquee.style.height = `${rect.height}px`;
}

function normalizeRect(end) {
  const a = start || { x: end.x, y: end.y };
  const x = Math.min(a.x, end.x);
  const y = Math.min(a.y, end.y);
  return {
    x,
    y,
    width: Math.abs(a.x - end.x),
    height: Math.abs(a.y - end.y),
  };
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.screenshot.cancel();
});

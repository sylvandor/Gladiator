import {silhouetteModel} from './visualMap.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const REGION_SHAPES = {
  head: '<ellipse cx="60" cy="28" rx="16" ry="18" />',
  chest: '<path d="M38 50 h44 l6 28 h-56 z" />',
  abdomen: '<path d="M40 80 h40 l-3 22 h-34 z" />',
  'right-arm': '<path d="M32 52 l-16 8 4 36 12 -4 6 -28 z" />',
  'left-arm': '<path d="M88 52 l16 8 -4 36 -12 -4 -6 -28 z" />',
  groin: '<path d="M46 102 h28 l-4 16 h-20 z" />',
  'right-leg': '<path d="M44 118 l-6 54 h16 l4 -54 z" />',
  'left-leg': '<path d="M76 118 l6 54 h-16 l-4 -54 z" />',
};

const REGION_HITS = {
  head: '<rect x="38" y="8" width="44" height="40" />',
  chest: '<rect x="36" y="46" width="48" height="36" />',
  abdomen: '<rect x="38" y="76" width="44" height="32" />',
  'right-arm': '<rect x="4" y="50" width="36" height="48" />',
  'left-arm': '<rect x="80" y="50" width="36" height="48" />',
  groin: '<rect x="40" y="96" width="40" height="40" />',
  'right-leg': '<rect x="28" y="118" width="32" height="56" />',
  'left-leg': '<rect x="60" y="118" width="32" height="56" />',
};

const ARMOR_SHAPES = {
  head: '<ellipse class="silhouette-armor" cx="60" cy="24" rx="17" ry="12" />',
  chest: '<path class="silhouette-armor" d="M42 54 h36 l3 20 h-42 z" />',
  abdomen: '<path class="silhouette-armor" d="M44 82 h32 l-2 14 h-28 z" />',
  'right-arm': '<path class="silhouette-armor" d="M28 62 l-8 4 2 18 8 -2 z" />',
  'left-arm': '<path class="silhouette-armor" d="M92 62 l8 4 -2 18 -8 -2 z" />',
  groin: '<path class="silhouette-armor" d="M48 104 h24 l-2 10 h-20 z" />',
  'right-leg': '<path class="silhouette-armor" d="M42 138 h14 v22 h-14 z" />',
  'left-leg': '<path class="silhouette-armor" d="M64 138 h14 v22 h-14 z" />',
};

export const renderBodySilhouette = (sheet, focusedArea = null) => {
  const model = sheet ?? {};
  const regions = silhouetteModel(model);
  const parts = regions.map((region) => {
    const focused = Number(focusedArea) === region.areaId;
    return `
      <g class="silhouette-region${focused ? ' is-focused' : ''}"
         data-action="focus-area"
         data-area="${region.areaId}"
         data-region="${region.id}"
         tabindex="0"
         role="button"
         aria-label="${region.label}: ${region.wounds} of ${region.capacity} wounds">
        <g class="silhouette-hit" fill="${region.color}" stroke="#5c4328" stroke-width="1.2">
          ${REGION_SHAPES[region.id]}
        </g>
        <g class="silhouette-tap" fill="transparent">${REGION_HITS[region.id]}</g>
        ${(region.id === 'head' ? region.armor.helmet : region.armor.present) ? ARMOR_SHAPES[region.id] : ''}
      </g>
    `;
  }).join('');

  return `
    <figure class="body-silhouette" data-gladiator-index="${model.index ?? ''}">
      <svg viewBox="0 0 120 180" role="img" aria-label="${escapeHtml(model.name)} body-area silhouette">
        <ellipse class="silhouette-shadow" cx="60" cy="168" rx="28" ry="6" />
        ${parts}
      </svg>
      <figcaption>Wounds · armor</figcaption>
    </figure>
  `;
};

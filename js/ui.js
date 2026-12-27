export const writeText = (id, text) =>
  document.getElementById(id).textContent = text || text === 0 ? text : '-';

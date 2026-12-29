// Todos los umbrales en un solo lugar. Distancias en "troncos" (largo hombro-cadera).
export const CFG = {
  minVisibility: 0.5,
  filter: { minCutoff: 1.5, beta: 2.0 },
  anchorSmoothing: 0.3,      // s, solo para detectar que el apoyo se movió
  maxJump: 0.35,             // salto imposible entre dos cuadros
  maxGapMs: 400,             // hueco máximo antes de descartar el ciclo en curso
  anchorMoved: 0.3,          // el apoyo se desplazó demasiado
  scaleChange: 0.35,         // cambió la distancia a la cámara (mediana de ~90 cuadros)
  defaultAmplitude: 0.10,    // amplitud mínima sin calibrar
  floorAmplitude: 0.03,
  amplitudeFraction: 0.55,   // del recorrido visto al calibrar
  noiseFactor: 5,
  returnFraction: 0.7,       // cuánto hay que regresar para cerrar el ciclo
  minCycleMs: 250,
  maxCycleMs: 10000,
  idleMs: 6000,
  readyMs: 5000,             // cuenta regresiva para acomodarte
  stillMs: 3000,
  moveMs: 10000,
  postureTolerance: { trunk: 12, knee: 18, elbow: 22 }, // grados
  staticRatio: 0.4,          // un apoyo debe moverse menos que esta fracción de lo que se mueve la cadera
  chartSeconds: 15,
};

export const SIDES = {
  right: { ear: 8, shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
  left: { ear: 7, shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
};
export const ANCHORS = ['ankle', 'knee', 'elbow', 'wrist', 'shoulder'];

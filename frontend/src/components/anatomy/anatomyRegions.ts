/**
 * Definición anatómica calibrada sobre las figuras 3D de TRUE Gym (viewBox 0 0 360 640).
 * 20 regiones musculares independientes alineadas con los slugs de backend/src/seed/catalog.ts
 * y el contrato compartido (/shared/types.ts).
 */

export type BodyOrientation = 'front' | 'back' | 'side';

export type AnatomyRegionId =
  | 'pectoral_mayor'
  | 'pectoral_superior'
  | 'deltoide_anterior'
  | 'deltoide_lateral'
  | 'deltoide_posterior'
  | 'biceps'
  | 'triceps'
  | 'antebrazo'
  | 'trapecio'
  | 'dorsal_ancho'
  | 'romboides'
  | 'erectores'
  | 'abdomen'
  | 'oblicuos'
  | 'gluteos'
  | 'cuadriceps'
  | 'isquiotibiales'
  | 'aductores'
  | 'abductores'
  | 'pantorrillas';

export interface AnatomyRegionDef {
  id: AnatomyRegionId;
  name: string;
  shortName: string;
  /** Slugs compatibles (tanto granulares de Claude como semillas offline). */
  canonicalSlugs: string[];
  /** Centro aproximado para enfoque/zoom en cada orientación. */
  focusPoint: Partial<Record<BodyOrientation, { x: number; y: number }>>;
  /** Rutas SVG anatómicas (máscara visual orgánica) por orientación. */
  visualPaths: Partial<Record<BodyOrientation, string[]>>;
  /** Áreas táctiles separadas (ergonómicas para uso con una mano). */
  hitPaths: Partial<Record<BodyOrientation, string[]>>;
  preferredOrientation: BodyOrientation;
}

export const ANATOMY_IMAGES: Record<BodyOrientation, string> = {
  front: '/anatomy/front/male-athletic-front.webp',
  back: '/anatomy/back/male-athletic-back.webp',
  side: '/anatomy/side/male-athletic-side.webp',
};

export const ANATOMY_REGIONS: AnatomyRegionDef[] = [
  {
    id: 'pectoral_superior',
    name: 'Pectoral superior',
    shortName: 'Pec. sup.',
    canonicalSlugs: ['pectoral_superior', 'pecho'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 180, y: 158 }, side: { x: 198, y: 162 } },
    visualPaths: {
      front: [
        'M133 158 C144 146 164 146 177 154 L177 169 C162 167 145 168 131 169 Z',
        'M227 158 C216 146 196 146 183 154 L183 169 C198 167 215 168 229 169 Z',
      ],
      side: ['M182 156 C198 156 208 164 212 174 L184 176 Z'],
    },
    hitPaths: {
      front: ['M129 146 H178 V170 H129 Z', 'M182 146 H231 V170 H182 Z'],
      side: ['M180 152 H214 V176 H180 Z'],
    },
  },
  {
    id: 'pectoral_mayor',
    name: 'Pectoral mayor',
    shortName: 'Pecho',
    canonicalSlugs: ['pecho', 'pectoral_mayor'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 180, y: 184 }, side: { x: 202, y: 186 } },
    visualPaths: {
      front: [
        'M128 168 C146 164 166 166 177 170 L177 196 C168 202 146 204 134 198 C126 192 125 178 128 168 Z',
        'M232 168 C214 164 194 166 183 170 L183 196 C192 202 214 204 226 198 C234 192 235 178 232 168 Z',
      ],
      side: ['M184 172 C202 172 216 180 216 194 C214 202 198 205 184 198 Z'],
    },
    hitPaths: {
      front: ['M124 167 H178 V204 H124 Z', 'M182 167 H236 V204 H182 Z'],
      side: ['M180 172 H218 V204 H180 Z'],
    },
  },
  {
    id: 'deltoide_anterior',
    name: 'Deltoide anterior',
    shortName: 'Delt. ant.',
    canonicalSlugs: ['deltoide_anterior', 'hombro'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 120, y: 164 }, side: { x: 182, y: 162 } },
    visualPaths: {
      front: [
        'M114 146 C126 142 136 148 134 164 C132 178 123 188 112 186 C106 174 106 156 114 146 Z',
        'M246 146 C234 142 224 148 226 164 C228 178 237 188 248 186 C254 174 254 156 246 146 Z',
      ],
      side: ['M170 144 C184 148 190 162 184 182 C176 184 168 176 166 162 Z'],
    },
    hitPaths: {
      front: ['M106 142 H136 V189 H106 Z', 'M224 142 H254 V189 H224 Z'],
      side: ['M166 142 H190 V184 H166 Z'],
    },
  },
  {
    id: 'deltoide_lateral',
    name: 'Deltoide lateral',
    shortName: 'Delt. lat.',
    canonicalSlugs: ['deltoide_lateral', 'hombro'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 105, y: 170 }, side: { x: 158, y: 162 } },
    visualPaths: {
      front: [
        'M103 150 C110 146 116 154 114 170 C112 184 106 194 98 192 C95 178 96 160 103 150 Z',
        'M257 150 C250 146 244 154 246 170 C248 184 254 194 262 192 C265 178 264 160 257 150 Z',
      ],
      side: ['M146 144 C162 138 174 146 174 166 C172 184 160 192 148 188 C142 174 142 154 146 144 Z'],
    },
    hitPaths: {
      front: ['M92 146 H115 V196 H92 Z', 'M245 146 H268 V196 H245 Z'],
      side: ['M140 138 H176 V192 H140 Z'],
    },
  },
  {
    id: 'deltoide_posterior',
    name: 'Deltoide posterior',
    shortName: 'Delt. post.',
    canonicalSlugs: ['deltoide_posterior', 'hombro'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 112, y: 164 }, side: { x: 142, y: 162 } },
    visualPaths: {
      back: [
        'M103 148 C118 142 132 148 131 166 C128 182 114 190 100 186 C95 174 96 158 103 148 Z',
        'M257 148 C242 142 228 148 229 166 C232 182 246 190 260 186 C265 174 264 158 257 148 Z',
      ],
      side: ['M134 150 C142 144 150 152 148 170 C146 184 138 188 132 180 C128 168 130 156 134 150 Z'],
    },
    hitPaths: {
      back: ['M94 142 H134 V190 H94 Z', 'M226 142 H266 V190 H226 Z'],
      side: ['M128 144 H152 V188 H128 Z'],
    },
  },
  {
    id: 'biceps',
    name: 'Bíceps',
    shortName: 'Bíceps',
    canonicalSlugs: ['biceps', 'braquial'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 100, y: 214 }, side: { x: 172, y: 210 } },
    visualPaths: {
      front: [
        'M96 190 C106 186 118 192 117 212 C114 230 102 242 92 238 C87 224 89 204 96 190 Z',
        'M264 190 C254 186 242 192 243 212 C246 230 258 242 268 238 C273 224 271 204 264 190 Z',
      ],
      side: ['M164 190 C176 188 184 198 182 218 C178 232 168 238 160 232 C158 218 160 202 164 190 Z'],
    },
    hitPaths: {
      front: ['M84 188 H120 V244 H84 Z', 'M240 188 H276 V244 H240 Z'],
      side: ['M158 188 H186 V238 H158 Z'],
    },
  },
  {
    id: 'triceps',
    name: 'Tríceps',
    shortName: 'Tríceps',
    canonicalSlugs: ['triceps'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 100, y: 212 }, side: { x: 148, y: 212 } },
    visualPaths: {
      back: [
        'M96 186 C108 184 118 192 116 214 C112 232 98 244 88 238 C84 222 88 200 96 186 Z',
        'M264 186 C252 184 242 192 244 214 C248 232 262 244 272 238 C276 222 272 200 264 186 Z',
      ],
      side: ['M140 188 C152 186 162 196 160 218 C156 234 146 240 138 232 C135 216 136 200 140 188 Z'],
    },
    hitPaths: {
      back: ['M82 184 H120 V244 H82 Z', 'M240 184 H278 V244 H240 Z'],
      side: ['M134 186 H162 V240 H134 Z'],
    },
  },
  {
    id: 'antebrazo',
    name: 'Antebrazo',
    shortName: 'Antebrazo',
    canonicalSlugs: ['antebrazo', 'braquiorradial', 'flexores_antebrazo', 'extensores_antebrazo'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 78, y: 274 }, back: { x: 80, y: 274 }, side: { x: 168, y: 270 } },
    visualPaths: {
      front: [
        'M84 242 C96 242 100 254 92 274 C84 294 74 308 64 306 C62 290 70 260 84 242 Z',
        'M276 242 C264 242 260 254 268 274 C276 294 286 308 296 306 C298 290 290 260 276 242 Z',
      ],
      back: [
        'M84 242 C96 242 100 254 92 276 C84 296 74 308 66 306 C64 290 72 260 84 242 Z',
        'M276 242 C264 242 260 254 268 276 C276 296 286 308 294 306 C296 290 288 260 276 242 Z',
      ],
      side: ['M146 238 C164 236 174 250 180 276 C184 294 182 308 172 308 C160 292 150 262 146 238 Z'],
    },
    hitPaths: {
      front: ['M58 240 H102 V310 H58 Z', 'M258 240 H302 V310 H258 Z'],
      back: ['M60 240 H104 V310 H60 Z', 'M256 240 H300 V310 H256 Z'],
      side: ['M144 236 H186 V310 H144 Z'],
    },
  },
  {
    id: 'trapecio',
    name: 'Trapecio',
    shortName: 'Trapecio',
    canonicalSlugs: ['trapecio', 'espalda'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 146 }, front: { x: 180, y: 136 } },
    visualPaths: {
      front: [
        'M136 142 C148 134 156 128 162 122 L166 142 C154 144 144 146 136 142 Z',
        'M224 142 C212 134 204 128 198 122 L194 142 C206 144 216 146 224 142 Z',
      ],
      back: [
        'M162 120 L198 120 C210 132 224 138 232 146 C216 154 202 164 194 180 L180 198 L166 180 C158 164 144 154 128 146 C136 138 150 132 162 120 Z',
      ],
    },
    hitPaths: {
      front: ['M134 120 H168 V146 H134 Z', 'M192 120 H226 V146 H192 Z'],
      back: ['M130 118 H230 V162 H130 Z'],
    },
  },
  {
    id: 'romboides',
    name: 'Romboides',
    shortName: 'Romboides',
    canonicalSlugs: ['romboides', 'espalda'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 178 } },
    visualPaths: {
      back: [
        'M146 156 C158 154 170 158 178 166 L178 202 C164 200 152 192 146 178 Z',
        'M214 156 C202 154 190 158 182 166 L182 202 C196 200 208 192 214 178 Z',
      ],
    },
    hitPaths: {
      back: ['M144 154 H216 V202 H144 Z'],
    },
  },
  {
    id: 'dorsal_ancho',
    name: 'Dorsal ancho',
    shortName: 'Dorsales',
    canonicalSlugs: ['dorsal_ancho', 'espalda'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 214 }, side: { x: 150, y: 214 } },
    visualPaths: {
      back: [
        'M124 178 C138 176 154 186 164 206 C168 224 162 246 146 254 C132 238 122 208 124 178 Z',
        'M236 178 C222 176 206 186 196 206 C192 224 198 246 214 254 C228 238 238 208 236 178 Z',
      ],
      side: ['M144 190 C158 188 168 202 164 226 C160 242 150 250 142 242 C138 224 140 204 144 190 Z'],
    },
    hitPaths: {
      back: ['M120 176 H166 V256 H120 Z', 'M194 176 H240 V256 H194 Z'],
      side: ['M138 188 H168 V252 H138 Z'],
    },
  },
  {
    id: 'erectores',
    name: 'Erectores espinales',
    shortName: 'Lumbar',
    canonicalSlugs: ['erectores', 'espalda'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 256 } },
    visualPaths: {
      back: [
        'M154 224 C164 220 174 224 178 232 L178 282 C164 282 152 276 148 264 C146 248 148 234 154 224 Z',
        'M206 224 C196 220 186 224 182 232 L182 282 C196 282 208 276 212 264 C214 248 212 234 206 224 Z',
      ],
    },
    hitPaths: {
      back: ['M146 222 H214 V284 H146 Z'],
    },
  },
  {
    id: 'abdomen',
    name: 'Zona abdominal',
    shortName: 'Abdomen',
    canonicalSlugs: ['abdomen', 'core'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 180, y: 248 }, side: { x: 204, y: 246 } },
    visualPaths: {
      front: [
        'M154 206 C168 202 192 202 206 206 C209 234 206 266 198 292 C188 298 172 298 162 292 C154 266 151 234 154 206 Z',
      ],
      side: ['M194 206 C208 206 216 222 216 248 C216 270 208 286 196 286 C190 264 190 230 194 206 Z'],
    },
    hitPaths: {
      front: ['M152 204 H208 V296 H152 Z'],
      side: ['M190 204 H218 V288 H190 Z'],
    },
  },
  {
    id: 'oblicuos',
    name: 'Oblicuos',
    shortName: 'Oblicuos',
    canonicalSlugs: ['oblicuos', 'core'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 142, y: 248 }, side: { x: 182, y: 248 } },
    visualPaths: {
      front: [
        'M132 208 C142 206 150 212 152 232 C154 256 154 276 146 286 C134 278 130 250 132 208 Z',
        'M228 208 C218 206 210 212 208 232 C206 256 206 276 214 286 C226 278 230 250 228 208 Z',
      ],
      side: ['M170 206 C184 206 192 222 192 250 C192 272 184 286 172 282 C164 262 164 228 170 206 Z'],
    },
    hitPaths: {
      front: ['M128 206 H153 V288 H128 Z', 'M207 206 H232 V288 H207 Z'],
      side: ['M164 206 H192 V286 H164 Z'],
    },
  },
  {
    id: 'gluteos',
    name: 'Glúteos',
    shortName: 'Glúteos',
    canonicalSlugs: ['gluteos'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 334 }, side: { x: 148, y: 326 } },
    visualPaths: {
      back: [
        'M126 296 C144 290 168 292 178 304 L178 368 C158 376 132 372 122 356 C118 334 120 310 126 296 Z',
        'M234 296 C216 290 192 292 182 304 L182 368 C202 376 228 372 238 356 C242 334 240 310 234 296 Z',
      ],
      side: ['M134 290 C152 288 166 300 166 328 C166 352 154 366 138 362 C128 346 126 312 134 290 Z'],
    },
    hitPaths: {
      back: ['M118 292 H242 V374 H118 Z'],
      side: ['M126 288 H168 V366 H126 Z'],
    },
  },
  {
    id: 'cuadriceps',
    name: 'Cuádriceps',
    shortName: 'Cuádriceps',
    canonicalSlugs: ['cuadriceps'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 180, y: 404 }, side: { x: 188, y: 406 } },
    visualPaths: {
      front: [
        'M126 376 C140 374 156 378 162 394 C164 414 158 436 146 446 C133 444 123 424 121 400 C121 388 123 380 126 376 Z',
        'M234 376 C220 374 204 378 198 394 C196 414 202 436 214 446 C227 444 237 424 239 400 C239 388 237 380 234 376 Z',
      ],
      side: ['M172 376 C192 372 206 384 206 406 C204 428 194 446 178 444 C168 428 168 396 172 376 Z'],
    },
    hitPaths: {
      front: ['M118 368 H166 V448 H118 Z', 'M194 368 H242 V448 H194 Z'],
      side: ['M168 370 H208 V446 H168 Z'],
    },
  },
  {
    id: 'isquiotibiales',
    name: 'Isquiotibiales',
    shortName: 'Femorales',
    canonicalSlugs: ['isquiotibiales', 'femorales'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 412 }, side: { x: 158, y: 412 } },
    visualPaths: {
      back: [
        'M124 374 C144 370 162 376 166 394 C166 420 158 444 144 454 C130 450 122 426 122 396 Z',
        'M236 374 C216 370 198 376 194 394 C194 420 202 444 216 454 C230 450 238 426 238 396 Z',
      ],
      side: ['M146 374 C162 372 172 384 170 412 C168 434 158 448 148 444 C142 426 142 394 146 374 Z'],
    },
    hitPaths: {
      back: ['M120 374 H168 V456 H120 Z', 'M192 374 H240 V456 H192 Z'],
      side: ['M142 372 H172 V448 H142 Z'],
    },
  },
  {
    id: 'aductores',
    name: 'Aductores',
    shortName: 'Aductores',
    canonicalSlugs: ['aductores'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 180, y: 392 } },
    visualPaths: {
      front: [
        'M158 366 C168 364 174 374 172 394 C168 412 162 426 154 422 C152 404 154 382 158 366 Z',
        'M202 366 C192 364 186 374 188 394 C192 412 198 426 206 422 C208 404 206 382 202 366 Z',
      ],
    },
    hitPaths: {
      front: ['M152 364 H176 V426 H152 Z', 'M184 364 H208 V426 H184 Z'],
    },
  },
  {
    id: 'abductores',
    name: 'Abductores',
    shortName: 'Abductores',
    canonicalSlugs: ['abductores'],
    preferredOrientation: 'front',
    focusPoint: { front: { x: 126, y: 348 }, side: { x: 158, y: 332 } },
    visualPaths: {
      front: [
        'M120 326 C128 324 134 336 132 356 C130 370 124 376 118 370 C116 354 117 338 120 326 Z',
        'M240 326 C232 324 226 336 228 356 C230 370 236 376 242 370 C244 354 243 338 240 326 Z',
      ],
      side: ['M150 314 C164 314 174 326 172 348 C168 362 156 364 148 354 C144 338 145 324 150 314 Z'],
    },
    hitPaths: {
      front: ['M114 324 H136 V374 H114 Z', 'M224 324 H246 V374 H224 Z'],
      side: ['M144 312 H174 V364 H144 Z'],
    },
  },
  {
    id: 'pantorrillas',
    name: 'Pantorrillas',
    shortName: 'Gemelos',
    canonicalSlugs: ['pantorrillas'],
    preferredOrientation: 'back',
    focusPoint: { back: { x: 180, y: 508 }, front: { x: 180, y: 508 }, side: { x: 152, y: 506 } },
    visualPaths: {
      front: [
        'M120 472 C134 468 148 474 152 496 C152 522 144 544 132 548 C122 536 117 506 120 472 Z',
        'M240 472 C226 468 212 474 208 496 C208 522 216 544 228 548 C238 536 243 506 240 472 Z',
      ],
      back: [
        'M120 470 C138 464 154 472 156 496 C156 524 146 548 134 552 C122 540 116 506 120 470 Z',
        'M240 470 C222 464 206 472 204 496 C204 524 214 548 226 552 C238 540 244 506 240 470 Z',
      ],
      side: ['M140 468 C154 466 164 478 164 504 C162 530 154 548 144 548 C136 530 135 496 140 468 Z'],
    },
    hitPaths: {
      front: ['M114 468 H156 V554 H114 Z', 'M204 468 H246 V554 H204 Z'],
      back: ['M114 466 H160 V556 H114 Z', 'M200 466 H246 V556 H200 Z'],
      side: ['M134 466 H168 V552 H134 Z'],
    },
  },
];

export const ANATOMY_REGION_BY_ID = new Map<AnatomyRegionId, AnatomyRegionDef>(
  ANATOMY_REGIONS.map((r) => [r.id, r]),
);

/** Mapa compatible con nombres legibles en español (incluye slugs antiguos y granulares). */
export const MUSCLE_DISPLAY_NAMES: Record<string, string> = {
  pecho: 'Pecho',
  pectoral_mayor: 'Pectoral mayor',
  pectoral_superior: 'Pectoral superior',
  hombro: 'Hombros',
  deltoide_anterior: 'Deltoide anterior',
  deltoide_lateral: 'Deltoide lateral',
  deltoide_posterior: 'Deltoide posterior',
  biceps: 'Bíceps',
  braquial: 'Braquial',
  triceps: 'Tríceps',
  antebrazo: 'Antebrazo',
  braquiorradial: 'Braquiorradial',
  flexores_antebrazo: 'Flexores del antebrazo',
  extensores_antebrazo: 'Extensores del antebrazo',
  espalda: 'Espalda',
  trapecio: 'Trapecio',
  dorsal_ancho: 'Dorsal ancho',
  romboides: 'Romboides',
  erectores: 'Erectores espinales',
  core: 'Core / Abdomen',
  abdomen: 'Zona abdominal',
  oblicuos: 'Oblicuos',
  gluteos: 'Glúteos',
  cuadriceps: 'Cuádriceps',
  femorales: 'Isquiotibiales',
  isquiotibiales: 'Isquiotibiales',
  aductores: 'Aductores',
  abductores: 'Abductores',
  pantorrillas: 'Pantorrillas',
  cardio: 'Cardio y Movilidad',
};

/**
 * Convierte cualquier slug de catálogo (de Claude o semilla offline) a una o más regiones anatómicas.
 */
export function resolveSlugsToRegions(slugs: string[]): AnatomyRegionId[] {
  const out = new Set<AnatomyRegionId>();
  for (const raw of slugs) {
    const s = raw.trim().toLowerCase();
    if (!s) continue;
    if (ANATOMY_REGION_BY_ID.has(s as AnatomyRegionId)) {
      out.add(s as AnatomyRegionId);
      continue;
    }
    switch (s) {
      case 'pecho':
        out.add('pectoral_mayor');
        out.add('pectoral_superior');
        break;
      case 'hombro':
      case 'hombros':
        out.add('deltoide_anterior');
        out.add('deltoide_lateral');
        out.add('deltoide_posterior');
        break;
      case 'espalda':
        out.add('dorsal_ancho');
        out.add('trapecio');
        out.add('romboides');
        out.add('erectores');
        break;
      case 'femorales':
      case 'isquios':
        out.add('isquiotibiales');
        break;
      case 'core':
        out.add('abdomen');
        out.add('oblicuos');
        break;
      case 'braquial':
        out.add('biceps');
        break;
      case 'braquiorradial':
      case 'flexores_antebrazo':
      case 'extensores_antebrazo':
        out.add('antebrazo');
        break;
      default: {
        for (const r of ANATOMY_REGIONS) {
          if (r.canonicalSlugs.includes(s)) out.add(r.id);
        }
      }
    }
  }
  return Array.from(out);
}

/**
 * Devuelve el slug de catálogo (compatible con seedData y backend) correspondiente a una región anatómica.
 */
export function regionToCatalogSlugs(regionId: AnatomyRegionId): string[] {
  const def = ANATOMY_REGION_BY_ID.get(regionId);
  return def ? def.canonicalSlugs : [regionId];
}

/**
 * Determina la mejor orientación inicial para un conjunto de músculos primarios.
 */
export function pickPreferredOrientation(primarySlugs: string[]): BodyOrientation {
  const regions = resolveSlugsToRegions(primarySlugs);
  if (regions.length === 0) return 'front';
  let frontScore = 0;
  let backScore = 0;
  for (const rId of regions) {
    const def = ANATOMY_REGION_BY_ID.get(rId);
    if (!def) continue;
    if (def.preferredOrientation === 'back') backScore += 2;
    else frontScore += 2;
  }
  return backScore > frontScore ? 'back' : 'front';
}

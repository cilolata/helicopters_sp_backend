/**
 * Modelo de ruído portado de:
 *   frontend/src/utils/noiseUtils.ts
 *   frontend/src/utils/exposureUtils.ts
 *
 * Deve evoluir junto com os arquivos do frontend.
 * Ao modificar constantes ou funções aqui, atualize também os arquivos
 * correspondentes no frontend (e vice-versa).
 */

// --- Noise propagation model (ISO 9613-2, free-field, point source) ---
// L_REF = 86 dB(A) @ 100 m: fleet average for AW109/AW139/AS350 mix in SP,
// directivity-corrected. α = 3.5 dB/km: mid-range ISO 9613-1 for SP conditions
// (25 °C, 70 % RH). Must stay in sync with frontend/src/utils/noiseUtils.ts.
export const L_REF_DB  = 86    // dB(A) at D_REF_M slant distance
export const D_REF_M   = 100   // reference slant distance (m)
export const ALPHA_DBK = 3.5   // atmospheric absorption (dB/km)
export const FEET_TO_M = 0.3048
export const SP_MSL_M  = 760   // mean SP terrain elevation above MSL (m)

/**
 * Altitude usada quando não há dado (pousado/heliporto): 30 m acima do terreno de SP.
 * Representa operação em rooftop típico do centro.
 */
export const HELIPAD_ALT_FT = Math.round((SP_MSL_M + 30) / FEET_TO_M) // ≈ 2592 ft

/**
 * Altitude efetiva (ft baro MSL) para o modelo de ruído: usa a altitude ADS-B
 * quando disponível e acima do piso de heliporto; caso contrário assume
 * HELIPAD_ALT_FT (operação baixa/rooftop — pior caso de ruído).
 */
export function effectiveAltFt(altitude?: number | null): number {
  return (altitude && altitude > HELIPAD_ALT_FT) ? altitude : HELIPAD_ALT_FT
}

function slantLp(slantM: number): number {
  return L_REF_DB
    + 20 * Math.log10(D_REF_M / slantM)
    - ALPHA_DBK * (slantM - D_REF_M) / 1000
}

/**
 * Returns the horizontal ground radius (metres) around a helicopter at the
 * given barometric altitude (feet MSL) where instantaneous noise = targetDb.
 * Returns 0 when the aircraft is too high for that level to reach the ground.
 *
 * Uses bisection (50 iterations → sub-millimetre precision).
 */
export function noiseRadiusM(altitudeFt: number, targetDb: number): number {
  const aglM = altitudeFt * FEET_TO_M - SP_MSL_M
  if (aglM <= 0) return 0
  if (slantLp(aglM) < targetDb) return 0
  let lo = 0, hi = 8000
  for (let i = 0; i < 50; i++) {
    const mid   = (lo + hi) / 2
    const slant = Math.sqrt(aglM * aglM + mid * mid)
    if (slantLp(slant) > targetDb) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * Raio estimado de um setor censitário médio de SP.
 * Derivado de: √(1.521 × 10⁹ m² / 26.889 / π) ≈ 134 m.
 */
export const SECTOR_R = 134

/**
 * Fração da área do círculo r1 (centrado a distância d) que cai dentro
 * do círculo r2 (centrado na origem). Retorna [0, 1].
 */
export function overlapFraction(d: number, r1: number, r2: number): number {
  if (r2 <= 0 || r1 <= 0)       return 0
  if (d >= r1 + r2)              return 0   // sem sobreposição
  if (d + r1 <= r2)              return 1   // setor totalmente dentro do anel
  if (d + r2 <= r1) {
    // anel totalmente dentro do setor — fração proporcional às áreas
    return (r2 * r2) / (r1 * r1)
  }
  // caso geral: área de lente (interseção de dois círculos)
  const a1   = Math.acos(Math.min(1, Math.max(-1, (d*d + r1*r1 - r2*r2) / (2*d*r1))))
  const a2   = Math.acos(Math.min(1, Math.max(-1, (d*d + r2*r2 - r1*r1) / (2*d*r2))))
  const tri  = Math.sqrt(Math.max(0,
    (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)
  ))
  const area = r1*r1*a1 + r2*r2*a2 - 0.5*tri
  return Math.min(1, area / (Math.PI * r1 * r1))
}

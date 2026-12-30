/** Une teinte par secteur d'activité (angle OKLCH). Les nuances claires et sombres sont dans index.css (--shade-N). */
const SECTOR_HUES: Record<string, number> = {
  Banques: 258,
  Industrie: 42,
  Énergie: 82,
  Agriculture: 142,
  Télécommunications: 200,
  Services: 300,
  Distribution: 350,
  Transport: 22,
}

/** Nombre de nuances bien distinctes dans une même teinte ; la suivante sert aux « Autres ». */
export const SHADES = 4

// Secteur ajouté plus tard : teinte stable tirée de son nom.
function sectorHue(sector: string): number {
  return SECTOR_HUES[sector] ?? [...sector].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 360
}

/** Nuance `rank` (0 = la plus marquée) de la teinte du secteur, et couleur du texte posé dessus. */
export function sectorShade(sector: string, rank: number): { fill: string; ink: string } {
  const step = Math.min(rank, SHADES) + 1
  return { fill: `oklch(var(--shade-${step}) ${sectorHue(sector)})`, ink: `var(--shade-${step}-ink)` }
}

export type Rgb = [number, number, number]

/** Clarté et saturation des nuances du thème clair : mêmes valeurs que --shade-N dans index.css, pour le PDF. */
const LIGHT_SHADES = [[0.4, 0.12], [0.54, 0.14], [0.68, 0.12], [0.8, 0.08], [0.91, 0.03]]

/** Même nuance que sectorShade en thème clair, en RVB : jsPDF ne connaît pas OKLCH. */
export function sectorShadeRgb(sector: string, rank: number): { fill: Rgb; ink: Rgb } {
  const step = Math.min(rank, SHADES)
  const [lightness, chroma] = LIGHT_SHADES[step]
  const angle = (sectorHue(sector) * Math.PI) / 180
  const [a, b] = [chroma * Math.cos(angle), chroma * Math.sin(angle)]
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const channel = (linear: number): number => {
    const v = Math.min(1, Math.max(0, linear))
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
  }
  return {
    fill: [
      channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ],
    ink: step < 2 ? [255, 255, 255] : [17, 17, 17],
  }
}

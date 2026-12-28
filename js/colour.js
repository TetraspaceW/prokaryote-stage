// CIELAB uses the CSS lab() white point, D50. RGB is linear sRGB in 0..1.
// The matrices combine sRGB ↔ XYZ, Bradford adaptation and normalisation
// by the D50 white, following https://www.w3.org/TR/css-color-4/#color-conversion-code
import { clamp } from './util.js';

const delta = 6 / 29;
const f = t => t > delta ** 3 ? Math.cbrt(t) : t / (3 * delta ** 2) + 4 / 29;
const inv = t => t > delta ? t ** 3 : 3 * delta ** 2 * (t - 4 / 29);
export const linearRGB = hex => [1, 3, 5].map(i => {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
export const rgbToHex = rgb => '#' + rgb.map(channel => {
  const v = clamp(channel);
  const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(255 * encoded).toString(16).padStart(2, '0');
}).join('');
export function rgbToLab([r, g, b]) {
  const [x, y, z] = [
    0.4522116582424807 * r + 0.39941225394293395 * g + 0.14837608781458556 * b,
    0.22249317711056532 * r + 0.7168870130944826 * g + 0.06061980979495235 * b,
    0.01687534092138681 * r + 0.11765941425612088 * g + 0.8654652448224924 * b,
  ];
  const l = f(y);
  return [116 * l - 16, 500 * (f(x) - l), 200 * (l - f(z))];
}
export function labToRGB([L, a, b]) {
  const l = (L + 16) / 116;
  const x = inv(l + a / 500), y = inv(l), z = inv(l - b / 200);
  return [
    3.0222336522944797 * x - 1.6173859980180425 * y - 0.4048476542764371 * z,
    -0.9438482461515553 * x + 1.9162543773959888 * y + 0.02759386875556646 * z,
    0.06938627393942115 * x - 0.2289767598151822 * y + 1.159590485875761 * z,
  ];
}
export const labString = (value, alpha = 1) => 'lab(' + value.join(' ') + (alpha === 1 ? '' : ' / ' + alpha) + ')';

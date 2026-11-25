import { Platform } from 'react-native';

// Dark only, and dim: near-black layers, warm off-white text, one muted blue. Nothing bright, nothing pure white.
export const C = {
  bg: '#121417',
  card: '#1b1e23',
  cardHigh: '#23272e',
  line: '#2c3037',
  text: '#e6e3dc',
  muted: '#9a9da4', // 6.6:1 on bg
  faint: '#8a8e95', // 5.6:1 on bg, 5.1 on card, 4.6 on cardHigh (rule 43da)
  accent: '#33405c',
  accentText: '#ece9e2',
  accentOn: '#52608a',
  ok: '#8fb59a',
  danger: '#d39a8f',
};

// Severity shades: lighter means worse, all desaturated so a bad week never glares.
export const SEV = ['#1d2026', '#384157', '#52608a', '#6f80b0'] as const;
export const SEV_TEXT = [C.muted, C.text, C.text, '#0f1115'] as const;
export const SEV_NAME = ['None', 'Mild', 'Moderate', 'Severe'] as const;

export const F = {
  serif: Platform.select({ ios: 'ui-serif', web: 'Georgia, "Times New Roman", serif', default: 'serif' }),
  sans: Platform.select({ ios: 'system-ui', web: '-apple-system, "Segoe UI", Roboto, Arial, sans-serif', default: 'normal' }),
};

export const S = { xs: 4, s: 8, m: 16, l: 24, xl: 32 };

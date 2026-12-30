import type { ThemeId } from '../types';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  isLight: boolean;
  dataTheme?: 'blue' | 'purple' | 'green';
  metaThemeColor: string;
  swatchBg: string;
  swatchAccent: string;
  description: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'dark',
    label: 'Gelap',
    isLight: false,
    metaThemeColor: '#09090b',
    swatchBg: '#0d1017',
    swatchAccent: '#3b82f6',
    description: 'Gelap netral yang nyaman di mata',
  },
  {
    id: 'light',
    label: 'Terang',
    isLight: true,
    metaThemeColor: '#f8fafc',
    swatchBg: '#f8fafc',
    swatchAccent: '#1d4ed8',
    description: 'Terang bersih untuk siang hari',
  },
  {
    id: 'blue',
    label: 'Biru',
    isLight: false,
    dataTheme: 'blue',
    metaThemeColor: '#061121',
    swatchBg: '#0a1c36',
    swatchAccent: '#38bdf8',
    description: 'Nuansa biru malam yang tenang',
  },
  {
    id: 'purple',
    label: 'Ungu',
    isLight: false,
    dataTheme: 'purple',
    metaThemeColor: '#110a1f',
    swatchBg: '#1b1130',
    swatchAccent: '#a855f7',
    description: 'Nuansa ungu gelap yang lembut',
  },
  {
    id: 'green',
    label: 'Hijau',
    isLight: false,
    dataTheme: 'green',
    metaThemeColor: '#051510',
    swatchBg: '#0b261d',
    swatchAccent: '#10b981',
    description: 'Nuansa hijau zamrud yang segar',
  },
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return (
    val === 'dark' ||
    val === 'light' ||
    val === 'blue' ||
    val === 'purple' ||
    val === 'green'
  );
}

export function getThemeOption(id: ThemeId): ThemeOption {
  return THEME_OPTIONS.find((t) => t.id === id) ?? THEME_OPTIONS[0];
}

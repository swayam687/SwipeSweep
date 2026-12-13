import type { PhotoItem } from '../types/photo';

interface MockSpec {
  id: string;
  name: string;
  originalSize: number;
  title: string;
  subtitle: string;
  accentA: string;
  accentB: string;
  width: number;
  height: number;
}

function createMockArtworkUrl(spec: MockSpec): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" width="800" height="1000">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${spec.accentA}" />
        <stop offset="100%" stop-color="${spec.accentB}" />
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="35%" r="55%">
        <stop offset="0%" stop-color="rgba(255,255,255,0.22)" />
        <stop offset="100%" stop-color="rgba(2,6,23,0)" />
      </radialGradient>
    </defs>
    <rect width="800" height="1000" fill="url(#bg)" />
    <rect width="800" height="1000" fill="url(#glow)" />
    <circle cx="580" cy="240" r="120" fill="rgba(255,255,255,0.12)" />
    <path d="M0 720 Q220 560 440 680 T800 620 L800 1000 L0 1000 Z" fill="rgba(2,6,23,0.42)" />
    <path d="M0 800 Q260 680 520 770 T800 740 L800 1000 L0 1000 Z" fill="rgba(2,6,23,0.68)" />
    <rect x="48" y="48" width="240" height="44" rx="22" fill="rgba(2,6,23,0.55)" />
    <text x="168" y="76" text-anchor="middle" fill="#e2e8f0" font-family="Inter, sans-serif" font-size="20" font-weight="600">${spec.subtitle}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const MOCK_SPECS: MockSpec[] = [
  {
    id: 'mock-1',
    name: 'IMG_4821.HEIC',
    originalSize: 6_400_000,
    title: 'Golden Gate Dusk',
    subtitle: '4032 × 3024 · HEIC',
    accentA: '#312e81',
    accentB: '#0f172a',
    width: 4032,
    height: 3024,
  },
  {
    id: 'mock-2',
    name: 'IMG_4822.JPG',
    originalSize: 4_850_000,
    title: 'Pocket Blur Shot',
    subtitle: '4032 × 3024 · JPEG',
    accentA: '#4c1d95',
    accentB: '#1e1b4b',
    width: 4032,
    height: 3024,
  },
  {
    id: 'mock-3',
    name: 'DSC_0914.PNG',
    originalSize: 9_120_000,
    title: 'Kyoto Bamboo Trail',
    subtitle: '3024 × 4032 · PNG',
    accentA: '#065f46',
    accentB: '#022c22',
    width: 3024,
    height: 4032,
  },
  {
    id: 'mock-4',
    name: 'Screenshot_2026_04.PNG',
    originalSize: 2_310_000,
    title: 'Receipt Duplicate',
    subtitle: '1170 × 2532 · PNG',
    accentA: '#334155',
    accentB: '#0f172a',
    width: 1170,
    height: 2532,
  },
  {
    id: 'mock-5',
    name: 'IMG_4839.HEIC',
    originalSize: 7_450_000,
    title: 'Pacific Coast Cliff',
    subtitle: '4032 × 3024 · HEIC',
    accentA: '#1e3a8a',
    accentB: '#090d16',
    width: 4032,
    height: 3024,
  },
  {
    id: 'mock-6',
    name: 'IMG_4840.WEBP',
    originalSize: 3_620_000,
    title: 'Coffee Table Light',
    subtitle: '3024 × 4032 · WebP',
    accentA: '#7c2d12',
    accentB: '#1c1917',
    width: 3024,
    height: 4032,
  },
];

export function createMockPhotos(): PhotoItem[] {
  const now = Date.now();
  return MOCK_SPECS.map((spec, idx) => {
    const url = createMockArtworkUrl(spec);
    return {
      id: spec.id,
      name: spec.name,
      originalSize: spec.originalSize,
      mimeType: 'image/svg+xml',
      width: spec.width,
      height: spec.height,
      createdAt: now - idx * 60_000,
      decision: 'pending',
      thumbnailUrl: url,
      fullResUrl: url,
      isMock: true,
    };
  });
}

import type { MetadataRoute } from 'next'
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '모아 프리뷰 · 기억을 잇는 AI',
    short_name: '모아 프리뷰',
    lang: 'ko',
    start_url: '/',
    display: 'standalone',
    background_color: '#faf9ff',
    theme_color: '#faf9ff',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}

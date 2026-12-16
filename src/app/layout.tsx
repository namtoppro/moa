import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

const font = localFont({
  src: '../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2',
  display: 'swap',
  weight: '100 900',
  variable: '--pretendard',
})
export const metadata: Metadata = {
  title: '모아 프리뷰 · 기억을 잇는 AI',
  description: '질문에 맞는 AI를 찾고 대화의 기억을 한곳에 보관해요.',
  icons: { icon: '/moa.svg', apple: '/apple-icon.png' },
  appleWebApp: { capable: true, title: '모아 프리뷰', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
}
export const viewport: Viewport = {
  themeColor: '#faf9ff',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
}
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={font.variable}>
      <body>{children}</body>
    </html>
  )
}

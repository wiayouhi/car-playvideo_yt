import type { Metadata } from 'next';
import Splash from '@/components/Splash';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'CarTune — YouTube Queue & Live Display',
  description: 'ระบบเปิดเพลงและคิววิดีโอ YouTube แบบเรียลไทม์ ค้นหาได้ไม่จำกัด พร้อมฟีดเพลง และจอภาพอัตโนมัติ',
  keywords: 'youtube queue, car music, shared playlist, monitor display, unlimited youtube search',
  openGraph: {
    title: 'CarTune — YouTube Queue & Live Display',
    description: 'เปิดเพลงร่วมกัน ค้นหาได้ไม่จำกัด พร้อมฟีดเพลงและจอภาพเรียลไทม์',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('seen'))document.documentElement.dataset.seen='1';else localStorage.setItem('seen','1')}catch(e){}" }} />
      </head>
      <body>
        <Splash />
        <div className="bg-ambient" aria-hidden="true">
          <div className="bg-orb bg-orb-1" />
          <div className="bg-orb bg-orb-2" />
          <div className="bg-orb bg-orb-3" />
          <div className="bg-grid" />
        </div>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

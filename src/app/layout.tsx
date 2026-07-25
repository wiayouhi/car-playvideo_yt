import type { Metadata } from 'next';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'CarTune — YouTube Queue for Your Car',
  description: 'Share music and videos with friends in your car. Create a room, add songs to the queue, and enjoy together.',
  keywords: 'youtube queue, car music, shared playlist, car entertainment',
  openGraph: {
    title: 'CarTune — YouTube Queue for Your Car',
    description: 'Share music with friends in your car',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body>
        <div className="bg-orbs" aria-hidden="true">
          <div className="bg-orb-mid" />
        </div>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

import '@/src/styles/global.css';
import { Providers } from './providers';

export const metadata = {
  title: 'TheSupaPress',
  description: 'TheSupaPress admin',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

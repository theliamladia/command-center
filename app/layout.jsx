import './globals.css';

export const metadata = {
  title: 'Command Center',
  description: 'What needs you, across Claude runs, mail, Teams and code.',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'Command', statusBarStyle: 'black-translucent' },
};

export const viewport = { themeColor: '#0b0b0d', colorScheme: 'dark', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

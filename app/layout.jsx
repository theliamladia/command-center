import './globals.css';

export const metadata = {
  title: 'Command Center',
  description: 'What needs you, across Claude runs, mail, Teams and code.',
  robots: { index: false, follow: false },
};

export const viewport = { themeColor: '#0b0b0d', colorScheme: 'dark' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Service Pulse · Morning overview', description: 'A focused morning review of service health, usage, and spend.' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}

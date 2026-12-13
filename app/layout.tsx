import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = {
  title: 'Series AR · Observatorio económico',
  description: 'Tablero interactivo para consultar, comparar y descargar indicadores económicos y sociales publicados por INDEC.',
  applicationName: 'Series AR'
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="es"><body>{children}</body></html>;
}

import { lazy, Suspense } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { Backdrop } from '@/components/Backdrop';
import { Spinner } from '@/components/Pixel';
import { isConfigured } from '@/lib/supabase';
import Player from '@/screens/Player';

// Admin se ucitava samo kad se otvori (igraci ga ne preuzimaju).
const Admin = lazy(() => import('@/admin/Admin'));
const QrPrint = lazy(() => import('@/admin/QrPrint'));

export default function App() {
  if (!isConfigured) {
    return (
      <p style={{ padding: 32, fontSize: 24 }}>
        Nedostaju VITE_SUPABASE_URL i VITE_SUPABASE_PUBLISHABLE_KEY (fajl .env.local ili podešavanja na Vercelu).
      </p>
    );
  }
  return (
    <HashRouter>
      <Backdrop />
      <Suspense
        fallback={
          <div style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh' }}>
            <Spinner label="Učitavanje..." />
          </div>
        }
      >
        <Routes>
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/qr" element={<QrPrint />} />
          <Route path="*" element={<Player />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}

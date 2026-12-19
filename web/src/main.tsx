import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './styles.css';
import Drive from './pages/Drive';
const Owner = lazy(() => import('./pages/Owner'));
const Home = lazy(() => import('./pages/Home'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/drive/:tripId/:token" element={<Drive />} />
          <Route path="/owner" element={<Owner />} />
          <Route path="*" element={<main className="drive msg"><p>This page doesn't exist. <a href="/">Go to Kohra Saathi</a></p></main>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);

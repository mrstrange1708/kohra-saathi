import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, Link } from 'react-router-dom';
import './styles.css';
import Drive from './pages/Drive';
const Owner = lazy(() => import('./pages/Owner'));

function Home() {
  return (
    <main className="home">
      <h1>Kohra Saathi</h1>
      <p>A fog co-driver for truck drivers on north Indian highways. It warns the driver before dense fog, in his own language, gets the owner's permission to stop, and guides him to a safe dhaba.</p>
      <Link className="cta" to="/owner">Open the fleet dashboard</Link>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/drive/:tripId/:token" element={<Drive />} />
          <Route path="/owner" element={<Owner />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);

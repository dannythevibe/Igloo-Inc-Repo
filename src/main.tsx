import React, { lazy, Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

// Each page is its own chunk: the TOSL ID page never downloads the 3D, and vice versa.
const Experience = lazy(() => import('../components/story/Experience').then((m) => ({ default: m.Experience })));
const AuthPage = lazy(() => import('./auth/AuthPage'));

const isAuth = (path: string) => path === '/id' || path.startsWith('/id/');

/** A tiny router: "/" is the story site, "/id" is TOSL ID. */
function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return <Suspense fallback={null}>{isAuth(path) ? <AuthPage /> : <Experience />}</Suspense>;
}

// Earlier versions (components/lab: the dome; components/originkit: the 2D hero)
// are kept in the repo but not mounted.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

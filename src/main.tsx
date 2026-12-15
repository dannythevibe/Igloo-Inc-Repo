import React, { lazy, Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

// Each page is its own chunk: the TOSL ID page never downloads the 3D, and vice versa.
const Experience = lazy(() => import('../components/story/Experience').then((m) => ({ default: m.Experience })));
const AuthPage = lazy(() => import('./auth/AuthPage'));
const Dashboard = lazy(() => import('./account/Dashboard'));

const isAuth = (path: string) => path === '/id' || path.startsWith('/id/');
const isAccount = (path: string) => path === '/account' || path.startsWith('/account/');

/** A tiny router: "/" is the story site, "/id" is TOSL ID sign-in, "/account" the TOSL ID dashboard. */
function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return <Suspense fallback={null}>{isAccount(path) ? <Dashboard /> : isAuth(path) ? <AuthPage /> : <Experience />}</Suspense>;
}

// (earlier versions of the site were removed; they live in git history)
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

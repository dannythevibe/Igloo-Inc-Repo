import React from 'react';
import ReactDOM from 'react-dom/client';
import { Experience } from '../components/story/Experience';
import './index.css';

// Earlier versions (components/lab: the dome; components/originkit: the 2D hero)
// are kept in the repo but not mounted.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Experience />
  </React.StrictMode>
);

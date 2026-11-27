import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { vigilarSalidas } from './api.js';
import './styles.css';
import './extras.css';

// Si regresó a la página sin haber cerrado sesión, se cierra antes de mostrar nada
vigilarSalidas(() => window.dispatchEvent(new Event('capa:logout')));

createRoot(document.getElementById('root')).render(
  <BrowserRouter basename={import.meta.env.BASE_URL}>
    <App />
  </BrowserRouter>,
);

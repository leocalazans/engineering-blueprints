import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// AETHER (aether-ds): tokens, estilos dos hosts e registro dos elementos aet-*.
// A linguagem/tema/densidade são os atributos data-aether-* do index.html.
import 'aether-ds/css';
import 'aether-ds/components.css';
import 'aether-ds';

import { App } from './App.tsx';
import './styles.css';

const container = document.getElementById('root');
if (container === null) throw new Error('#root não encontrado');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

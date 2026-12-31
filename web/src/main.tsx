import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-extra-condensed';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { live } from './live.ts';

live.start();
createRoot(document.getElementById('root')!).render(<App />);

import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-extra-condensed';
import './styles.css';
import './motion.ts';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { live } from './live.ts';
import { captain } from './me.ts';

live.start();
void captain.resume();
createRoot(document.getElementById('root')!).render(<App />);

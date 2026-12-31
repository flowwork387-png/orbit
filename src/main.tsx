import {createRoot} from 'react-dom/client';
import {ReplySetup} from './nx';
import App from './App.tsx';
import './index.css';
import {CallManager} from './components/CallManager';

createRoot(document.getElementById('root')!).render(<><App /><CallManager /><ReplySetup /></>);

// Version badge (change on every release) and periodic update check
const badge = document.createElement('div');
badge.textContent = 'v2.1';
badge.style.cssText = 'position:fixed;bottom:2px;left:6px;z-index:9999;font-size:10px;opacity:.6;pointer-events:none';
document.body.appendChild(badge);
setInterval(() => void navigator.serviceWorker?.getRegistration().then((r) => r?.update()), 30 * 60 * 1000);

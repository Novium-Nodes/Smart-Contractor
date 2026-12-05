import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import XLSX from 'xlsx-js-style';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import App from './App.tsx';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import './index.css';

// Attach export libraries to window for local offline access
(window as any).XLSX = XLSX;
(window as any).html2canvas = html2canvas;
(window as any).jspdf = { jsPDF };
(window as any).CapacitorFilesystem = { Filesystem, Directory };
(window as any).CapacitorShare = Share;

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}



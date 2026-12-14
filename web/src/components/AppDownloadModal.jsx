import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Smartphone, QrCode, X, CheckCircle2, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api';

export default function AppDownloadModal({ open, onClose }) {
  const [info, setInfo] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const DIRECT_APK_URL = 'https://friends-space.onrender.com/downloads/FriendSpace.apk';

  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(DIRECT_APK_URL, { width: 220, margin: 2 })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
    apiFetch('/api/app-download/info')
      .then((data) => {
        setInfo(data);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  async function handleInstallPwa() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
    } else {
      alert('In Chrome/Edge address bar, click the Install icon (or Android menu -> "Add to Home Screen") to install FriendSpace!');
    }
  }

  function downloadMobileLauncher() {
    const expoUrl = info?.expoUrl || 'exp://localhost:8081';
    const webUrl = window.location.origin;
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FriendSpace Mobile App</title>
<style>body{font-family:system-ui,sans-serif;background:#090d16;color:#fff;display:grid;place-items:center;min-height:100vh;padding:20px;margin:0}
.box{max-width:420px;background:#111827;border:1px solid #334155;border-radius:20px;padding:24px;text-align:center}
a{display:block;background:#6366f1;color:#fff;text-decoration:none;padding:12px 16px;border-radius:12px;font-weight:700;margin:10px 0}</style>
</head><body><div class="box">
<h2>FriendSpace Mobile v1.0</h2>
<p>Open FriendSpace directly in Expo Go on your phone or launch the Mobile Web App:</p>
<a href="${expoUrl}">Open in Expo Go (${expoUrl})</a>
<a href="${webUrl}" style="background:#10b981">Launch FriendSpace Web App</a>
</div></body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'FriendSpace-App-Launcher.html';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-badge" style={{ width: 32, height: 32 }}>FS</div>
            <div>
              <h3 style={{ margin: 0, fontSize: 18 }}>Download FriendSpace App</h3>
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>Android Mobile &amp; Installable Web App</span>
            </div>
          </div>
          <button className="btn-ghost" onClick={onClose} style={{ padding: 6 }}>
            <X size={18} />
          </button>
        </div>

        <div className="card" style={{ background: 'rgba(16, 185, 129, 0.08)', borderColor: 'rgba(16, 185, 129, 0.35)', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Smartphone size={18} color="#10b981" />
            <strong>Android APK Package</strong>
            {info?.apkAvailable && (
              <span className="badge-count" style={{ background: '#10b981' }}>
                READY ({info.apkSizeMb} MB)
              </span>
            )}
          </div>
          {info?.apkAvailable ? (
            <>
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: '6px 0 12px' }}>
                Direct APK installer is ready on the server ({info.apkFilename}). Click below to download and install on Android:
              </p>
              <a className="btn-download" href={info.apkUrl} download={info.apkFilename} style={{ width: '100%', justifyContent: 'center' }}>
                <Download size={16} /> Download {info.apkFilename}
              </a>
            </>
          ) : (
            <>
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: '6px 0 10px' }}>
                Want direct `.apk` download here? Place any EAS-built `.apk` inside{' '}
                <code>backend/downloads/FriendSpace.apk</code> and it will appear automatically! Meanwhile, you can download the instant App Launcher or install as an app below:
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn-download" onClick={downloadMobileLauncher} style={{ flex: 1, justifyContent: 'center' }}>
                  <Download size={16} /> Download App Launcher
                </button>
                <button className="btn-primary" onClick={handleInstallPwa} style={{ flex: 1, justifyContent: 'center' }}>
                  <CheckCircle2 size={16} /> Install as App (PWA)
                </button>
              </div>
            </>
          )}
        </div>

        <div className="card" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="FriendSpace APK QR" style={{ width: 120, height: 120, borderRadius: 12, background: '#fff' }} />
          ) : (
            <div style={{ width: 120, height: 120, borderRadius: 12, background: '#1e293b', display: 'grid', placeItems: 'center' }}>
              <QrCode size={36} color="#94a3b8" />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 180 }}>
            <h4 style={{ margin: '0 0 6px' }}>Scan to Download APK</h4>
            <p style={{ color: 'var(--muted)', fontSize: 12, lineHeight: 1.5, margin: '0 0 10px' }}>
              Scan this QR code with your phone camera to start downloading <code>FriendSpace.apk</code> directly in your browser:
            </p>
            <a className="btn-ghost" href={DIRECT_APK_URL} style={{ fontSize: 12 }}>
              <ExternalLink size={14} /> Direct APK Download Link
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

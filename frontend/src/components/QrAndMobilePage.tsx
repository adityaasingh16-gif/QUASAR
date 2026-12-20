import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { Camera, Compass, Download, QrCode, Smartphone, Upload } from 'lucide-react';
import { resolveQrCode, trackAnalyticsEvent, useCampusApi } from '../data/campusApi';
import { findCatalogRoom, floorName, resolveQrRoom, roomHash, useCampusCatalog } from '../data/campusCatalog';
import { useCampusStore } from '../store/useCampusStore';
import { VppcoeEmblem } from './BrandAssets';
import { DownloadProjectZipButton } from './DownloadProjectZipButton';

export function QrAndMobilePage() {
  const setActiveSection = useCampusStore((s) => s.setActiveSection);
  const { catalog, status, retry } = useCampusCatalog();

  const [selectedQrRoomId, setSelectedQrRoomId] = useState('F4-411&412');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [scanStatus, setScanStatus] = useState<string>(
    'Upload a campus QR plaque image or activate camera scan.'
  );
  const [cameraActive, setCameraActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);

  const selectedRoom = findCatalogRoom(catalog, selectedQrRoomId);
  useEffect(() => {
    if (catalog?.rooms.length && !findCatalogRoom(catalog, selectedQrRoomId)) {
      setSelectedQrRoomId(catalog.rooms[0].id);
    }
  }, [catalog, selectedQrRoomId]);

  const qrPayload =
    selectedRoom
      ? typeof window !== 'undefined'
        ? `${window.location.origin}/#${roomHash(selectedRoom.id)}`
        : `vppcoeva://room/${encodeURIComponent(selectedRoom.id)}`
      : '';

  useEffect(() => {
    let active = true;
    setQrDataUrl('');
    if (!qrPayload) return;
    QRCode.toDataURL(qrPayload, {
      width: 280,
      margin: 2,
      color: {
        dark: '#070A10',
        light: '#F8FAFC',
      },
    })
      .then((url) => { if (active) setQrDataUrl(url); })
      .catch(() => {});
    return () => { active = false; };
  }, [qrPayload]);

  const stopCamera = () => {
    cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const handleDecodedQrText = (decoded: string) => {
    const found = resolveQrRoom(catalog, decoded);

    if (found) {
      stopCamera();
      setScanStatus(`Decoded ${found.name} (${catalog ? floorName(catalog, found.floor) : found.floor}). Opening 3D Twin...`);
      void trackAnalyticsEvent({ eventName: 'qr_resolved', floorLevel: found.floor, targetType: 'room' });
      window.location.hash = roomHash(found.id);
      setActiveSection('campus3d');
      return;
    }

    if (useCampusApi) {
      const controller = new AbortController();
      void resolveQrCode(decoded, controller.signal)
        .then((resolved) => {
          if (!resolved) {
            setScanStatus(`Scanned code "${decoded}" — not a recognized VPPCOE&VA identifier.`);
            return;
          }
          stopCamera();
          void trackAnalyticsEvent({ eventName: 'qr_resolved', targetType: resolved.targetType });
          setScanStatus(`Resolved ${resolved.label} (${resolved.targetType}). Opening view...`);
          if (resolved.roomId) {
            window.location.hash = roomHash(resolved.roomId);
            setActiveSection('campus3d');
          } else {
            window.history.replaceState(null, '', resolved.deepLink);
            setActiveSection('navigate');
          }
        })
        .catch(() => {
          setScanStatus(`Scanned code "${decoded}" — not a recognized VPPCOE&VA room identifier.`);
        });
      return;
    }

    setScanStatus(`Scanned code "${decoded}" — not a recognized VPPCOE&VA room identifier.`);
  };

  const startCameraScan = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanStatus('Camera API unavailable in this browser. Use QR Image Upload instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setScanStatus('Camera active. Point at any VPPCOE&VA QR wayfinding plaque...');

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
          const loop = () => {
            const video = videoRef.current;
            const canvas = scanCanvasRef.current;
            if (!video || !canvas || !streamRef.current) return;
            if (video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(imgData.data, imgData.width, imgData.height);
                if (code?.data) {
                  handleDecodedQrText(code.data);
                  return;
                }
              }
            }
            rafRef.current = requestAnimationFrame(loop);
          };
          rafRef.current = requestAnimationFrame(loop);
        }
      }, 80);
    } catch {
      setScanStatus('Camera permission declined or unavailable. Upload a QR image to test decoding.');
    }
  };

  const handleUploadQrImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(data.data, data.width, data.height);
        if (decoded?.data) {
          handleDecodedQrText(decoded.data);
        } else {
          setScanStatus('Could not detect a valid QR code inside that image.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl || !selectedRoom) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `VPPCOEVA-Room-${selectedRoom.no.replace(/\s+/g, '-')}-QR.png`;
    link.click();
  };

  if (status === 'loading') return <p role="status" className="p-6">Loading campus rooms…</p>;
  if (status === 'error') return <p role="alert" className="p-6">Campus rooms could not be loaded. <button onClick={retry} className="underline">Try again</button></p>;
  if (!catalog?.rooms.length || !selectedRoom) return <p role="status" className="p-6">No campus rooms available for QR generation.</p>;

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#070A10] text-slate-100 px-4 sm:px-6 py-8">
      <div className="max-w-[1280px] mx-auto space-y-8">
        <div className="pb-5 border-b border-white/10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-orange-400">
              PHYSICAL-TO-DIGITAL CAMPUS BRIDGE
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              QR Wayfinding &amp; Mobile Campus Companion
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">
              Generate printable architectural QR signage plaques for any classroom, studio, or lab,
              or scan a campus QR marker to launch directly into its 3D location and route.
            </p>
          </div>
          <DownloadProjectZipButton label="Download Source (.zip)" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Column 1: QR Signage Generator */}
          <section className="lg:col-span-5 p-5 rounded-xl bg-[#0B101B] border border-white/10 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <QrCode className="w-4 h-4 text-orange-400" />
              Campus QR Signage Generator
            </div>

            <div>
              <label
                htmlFor="qr-room-select"
                className="block text-xs text-slate-400 mb-1.5"
              >
                Select Campus Room / Landmark
              </label>
              <select
                id="qr-room-select"
                value={selectedQrRoomId}
                onChange={(e) => setSelectedQrRoomId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#070A10] border border-white/15 text-sm text-white focus:outline-none focus:border-orange-500"
              >
                {catalog.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    [{floorName(catalog, r.floor)}] {r.name} ({r.no})
                  </option>
                ))}
              </select>
            </div>

            {/* Printable Architectural Signage Mockup */}
            <div className="p-5 rounded-xl bg-[#070A10] border border-white/12 flex flex-col sm:flex-row items-center gap-5">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${selectedRoom.name}`}
                  className="w-36 h-36 rounded-lg border-4 border-white shrink-0"
                />
              )}
              <div className="space-y-1.5 text-center sm:text-left min-w-0">
                <div className="inline-flex items-center gap-2">
                  <VppcoeEmblem className="w-5 h-5" />
                  <span className="font-mono text-[11px] text-orange-400 font-semibold">
                    VPPCOE&amp;VA SIGNAGE
                  </span>
                </div>
                <div className="font-display text-lg font-bold text-white leading-tight">
                  {selectedRoom.name}
                </div>
                <div className="text-xs font-mono text-cyan-300">
                  ROOM {selectedRoom.no} · {floorName(catalog, selectedRoom.floor)}
                </div>
                <div className="text-[11px] text-slate-400">
                  Scan to open 3D Digital Twin &amp; multi-floor wayfinding.
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadQrPng}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download QR PNG
              </button>
              <button
                type="button"
                onClick={() => { window.location.hash = roomHash(selectedRoom.id); setActiveSection('campus3d'); }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                Test Deep Link
              </button>
            </div>
          </section>

          {/* Column 2: Real QR Scanner (Camera + Image Upload) */}
          <section className="lg:col-span-4 p-5 rounded-xl bg-[#0B101B] border border-white/10 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Camera className="w-4 h-4 text-cyan-400" />
              QR Wayfinding Scanner
            </div>

            <div className="relative h-56 rounded-xl bg-[#070A10] border border-white/10 overflow-hidden flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <canvas ref={scanCanvasRef} className="hidden" />
                </>
              ) : (
                <div className="text-center px-5 space-y-2">
                  <QrCode className="w-10 h-10 text-slate-600 mx-auto" />
                  <div className="text-xs text-slate-400">{scanStatus}</div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={cameraActive ? stopCamera : startCameraScan}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  cameraActive
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                    : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraActive ? 'Stop Camera' : 'Scan with Camera'}
              </button>

              <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/12 text-xs font-medium text-slate-200 cursor-pointer transition-colors whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                Upload QR
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadQrImage(f);
                  }}
                />
              </label>
            </div>

            <div className="text-[11px] text-slate-400">
              Tip: Download the QR PNG on the left and upload it here to test end-to-end decoding.
            </div>
          </section>

          {/* Column 3: Mobile Campus Experience Companion Spec */}
          <section className="lg:col-span-3 p-5 rounded-xl bg-[#0B101B] border border-white/10 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Smartphone className="w-4 h-4 text-orange-400" />
              Mobile Experience
            </div>

            <div className="p-4 rounded-xl bg-[#070A10] border border-white/10 space-y-3">
              <div className="text-xs font-mono text-cyan-300">ADAPTIVE TOUCH SHELL</div>
              <p className="text-xs text-slate-300 leading-relaxed">
                On smartphones (&lt;768px), the interface switches automatically to a thumb-first
                bottom navigation bar, touch orbit gestures, and one-tap 2D Blueprint fallback for
                battery-efficient wayfinding.
              </p>
              <div className="space-y-1.5 pt-2 border-t border-white/8 text-[11px] text-slate-400">
                <div>· 44px+ touch targets &amp; safe-area insets</div>
                <div>· Quick Floor Picker &amp; Room Search</div>
                <div>· Offline-friendly SVG 2D Floor Plans</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                window.location.hash = roomHash(selectedRoom.id, true);
                setActiveSection('navigate');
              }}
              className="w-full py-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-white transition-colors"
            >
              Navigate to {selectedRoom.no} from Entrance
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

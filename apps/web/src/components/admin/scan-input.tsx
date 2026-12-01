'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, ScanLine, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

declare global {
  interface Window {
    BarcodeDetector?: new (o?: { formats?: string[] }) => { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
  }
}

/**
 * Large scan field. USB/Bluetooth scanners act as keyboards (type + Enter) and work everywhere.
 * Camera scanning uses the browser BarcodeDetector API (Chrome/Edge on Android, ChromeOS, macOS);
 * the camera button is hidden where it isn't supported.
 */
export function ScanInput({ onScan, placeholder = 'Scan or type barcode / SKU', busy, className, autoFocus = true }: { onScan: (code: string) => void; placeholder?: string; busy?: boolean; className?: string; autoFocus?: boolean }) {
  const [v, setV] = useState('');
  const [cam, setCam] = useState(false);
  const [supported, setSupported] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setSupported(typeof window !== 'undefined' && !!window.BarcodeDetector && !!navigator.mediaDevices), []);
  const submit = (code: string) => {
    const c = code.trim();
    if (!c) return;
    onScan(c);
    setV('');
    ref.current?.focus();
  };
  return (
    <div className={className}>
      <form onSubmit={(e) => { e.preventDefault(); submit(v); }} className="flex gap-2">
        <div className="relative flex-1">
          <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input ref={ref} autoFocus={autoFocus} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="h-14 rounded-xl pl-11 text-lg tracking-wide" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="text" aria-label="Scan code" />
        </div>
        {supported && <Button type="button" variant="outline" className="h-14 w-14 rounded-xl" onClick={() => setCam(true)} aria-label="Scan with camera"><Camera /></Button>}
        <Button type="submit" className="h-14 rounded-xl px-6" loading={busy}>Enter</Button>
      </form>
      {cam && <CameraScanner onClose={() => { setCam(false); ref.current?.focus(); }} onResult={(c) => { setCam(false); submit(c); }} />}
    </div>
  );
}

function CameraScanner({ onResult, onClose }: { onResult: (c: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new window.BarcodeDetector!({ formats: ['ean_13', 'code_128', 'qr_code', 'ean_8', 'code_39'] });
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const found = await det.detect(video.current);
            if (found[0]?.rawValue) {
              navigator.vibrate?.(60);
              return onResult(found[0].rawValue);
            }
          } catch { /* frame not ready */ }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        setErr((e as Error).message || 'Camera unavailable');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="flex items-center justify-between p-4 text-white"><span className="text-sm">Point at a barcode or QR code</span><button onClick={onClose} aria-label="Close camera"><X /></button></div>
      <div className="relative flex-1">
        <video ref={video} className="h-full w-full object-cover" playsInline muted />
        <div className={cn('pointer-events-none absolute inset-x-10 top-1/2 h-40 -translate-y-1/2 rounded-2xl border-2 border-white/80')} />
        {err && <p className="absolute inset-x-0 bottom-10 text-center text-sm text-white">{err}</p>}
      </div>
    </div>
  );
}

/** Short audio cue for scan feedback (no asset files needed). */
export function beep(ok: boolean) {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220;
    g.gain.value = 0.06;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
  } catch { /* ignore */ }
}

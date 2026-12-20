import { Download } from 'lucide-react';
import { useState } from 'react';

export function DownloadProjectZipButton({
  className = '',
  label = 'Download Project (.zip)',
}: {
  className?: string;
  label?: string;
}) {
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/vppcoeva-digital-campus.zip');
      if (!res.ok) throw new Error('ZIP archive unavailable');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vppcoeva-digital-campus.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      // Direct fallback link navigation
      const a = document.createElement('a');
      a.href = '/vppcoeva-digital-campus.zip';
      a.download = 'vppcoeva-digital-campus.zip';
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      disabled={downloading}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-60 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      <Download className="w-3.5 h-3.5" />
      <span>{downloading ? 'Preparing ZIP...' : label}</span>
    </button>
  );
}

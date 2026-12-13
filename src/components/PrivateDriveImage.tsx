import React, { useEffect, useState } from 'react';
import { ExternalLink, ImageOff, Loader2, Maximize2 } from 'lucide-react';
import { fetchPrivateDriveImageUrl } from '../services/googleSheetsDrive';

interface PrivateDriveImageProps {
  fileId: string;
  webViewLink?: string;
  token: string | null;
  alt: string;
  onExpand?: (resolvedUrl: string) => void;
  className?: string;
}

export const PrivateDriveImage: React.FC<PrivateDriveImageProps> = ({
  fileId,
  webViewLink,
  token,
  alt,
  onExpand,
  className = 'w-full h-36 object-cover rounded-lg',
}) => {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!fileId || !token) {
      setSrc(null);
      return;
    }
    setLoading(true);
    setError(null);
    fetchPrivateDriveImageUrl(token, fileId)
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load image');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fileId, token]);

  if (!fileId && !webViewLink) {
    return (
      <div className="w-full h-36 bg-slate-100 border border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400 text-xs gap-1.5">
        <ImageOff className="w-5 h-5" />
        <span>No consignment image attached</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="w-full h-36 bg-slate-100 border border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-500 text-xs gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-red-800" />
        <span>Loading consignment image...</span>
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="w-full h-36 bg-slate-100 border border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-500 text-xs px-3 text-center gap-2">
        <ImageOff className="w-5 h-5 text-slate-400" />
        <span>{error || 'Private consignment image'}</span>
        {webViewLink && (
          <a
            href={webViewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-md transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Image in Drive
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="relative group">
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${className} border border-slate-200 bg-slate-100`}
      />
      {onExpand && (
        <button
          type="button"
          onClick={() => onExpand(src)}
          aria-label="Preview consignment image"
          className="absolute bottom-2 right-2 p-1.5 bg-red-800 hover:bg-red-900 text-white rounded-md transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

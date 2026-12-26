import React, { useEffect, useState } from 'react';
import { getStudioInitials } from '../lib/imageUtils';

interface BrandEmblemProps {
  className?: string;
  logoUrl?: string;
  studioName?: string;
  textClassName?: string;
}

const MASCOT_LOGO_SRC = '/src/assets/images/red_goat_mascot_logo_1797435222504.jpg';

export const BrandEmblem: React.FC<BrandEmblemProps> = ({
  className = 'w-9 h-9',
  logoUrl,
  studioName,
  textClassName = 'text-xs',
}) => {
  const [customImgFailed, setCustomImgFailed] = useState(false);
  const [mascotFailed, setMascotFailed] = useState(false);

  useEffect(() => {
    setCustomImgFailed(false);
  }, [logoUrl]);

  const cleanLogo = (logoUrl || '').trim();
  const hasCustomLogo = cleanLogo.length > 0 && !customImgFailed;
  const initials = getStudioInitials(studioName);

  if (hasCustomLogo) {
    return (
      <div
        className={`rounded-full overflow-hidden bg-white ring-2 ring-[#D4A742]/80 shadow-sm flex items-center justify-center shrink-0 ${className}`}
      >
        <img
          src={cleanLogo}
          alt={studioName ? `Logo ${studioName}` : 'Logo Studio'}
          referrerPolicy="no-referrer"
          onError={() => setCustomImgFailed(true)}
          className="w-full h-full object-contain bg-white"
        />
      </div>
    );
  }

  if (studioName && studioName.trim().length > 0) {
    return (
      <div
        aria-label={studioName}
        className={`rounded-full overflow-hidden bg-gradient-to-br from-[#005E7C] to-[#003446] ring-2 ring-[#D4A742]/80 shadow-sm flex items-center justify-center shrink-0 ${className}`}
      >
        <span
          className={`font-display font-bold tracking-wide text-[#E8C56E] select-none leading-none ${textClassName}`}
        >
          {initials}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`rounded-full overflow-hidden bg-white ring-2 ring-[#D4A742]/75 shadow-sm flex items-center justify-center shrink-0 ${className}`}
    >
      {!mascotFailed ? (
        <img
          src={MASCOT_LOGO_SRC}
          alt="Logo Studio Wedding Pro"
          referrerPolicy="no-referrer"
          onError={() => setMascotFailed(true)}
          className="w-full h-full object-cover scale-110"
        />
      ) : (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full p-1"
          aria-hidden="true"
        >
          <path
            d="M17 16C12 10 8 13 9 18C12 16 15 17 17 20"
            stroke="#111827"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="#DC2626"
          />
          <path
            d="M31 16C36 10 40 13 39 18C36 16 33 17 31 20"
            stroke="#111827"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="#DC2626"
          />
          <path
            d="M16 20L24 15L32 20L30 34L24 39L18 34L16 20Z"
            fill="#DC2626"
            stroke="#111827"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M21 31H27" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
};

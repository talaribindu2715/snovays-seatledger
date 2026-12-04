import { useEffect, useState } from 'react';
import { getEventCoverImage } from '../eventCovers';
import { EventCoverArtwork, resolveEventCategory } from './Icons';

interface EventCoverMediaProps {
  event: {
    id?: string;
    name: string;
    category?: string;
    description?: string;
    venue?: string;
    image_url?: string | null;
  };
  className?: string;
}

export function EventCoverMedia({ event, className = '' }: EventCoverMediaProps) {
  const src = getEventCoverImage(event);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
  }, [src]);

  const category = resolveEventCategory(
    event.category,
    event.name,
    event.description || '',
    event.venue || '',
  );

  const showFallback = !src || failedSrc === src;

  return (
    <>
      {showFallback ? (
        <EventCoverArtwork category={category} />
      ) : (
        <img
          src={src}
          alt={event.name}
          loading="lazy"
          className={`sl-cover-img ${className}`.trim()}
          onError={() => setFailedSrc(src)}
        />
      )}
      <div className="sl-cover-vignette" aria-hidden="true" />
    </>
  );
}

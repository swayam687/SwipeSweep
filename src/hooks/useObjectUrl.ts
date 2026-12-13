import { useEffect, useState } from 'react';
import { resolvePhotoFullResUrl } from '../lib/import/importPhotos';
import type { PhotoItem } from '../types/photo';

export function usePhotoDisplayUrl(photo: PhotoItem | undefined): string {
  const [url, setUrl] = useState<string>(() => photo?.fullResUrl ?? photo?.thumbnailUrl ?? '');

  useEffect(() => {
    if (!photo) {
      setUrl('');
      return;
    }

    if (photo.fullResUrl) {
      setUrl(photo.fullResUrl);
      return;
    }

    setUrl(photo.thumbnailUrl);

    if (photo.isMock) {
      return;
    }

    let cancelled = false;
    void resolvePhotoFullResUrl(photo.id).then((resolved) => {
      if (!cancelled && resolved) {
        setUrl(resolved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [photo]);

  return url;
}

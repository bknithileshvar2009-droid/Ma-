import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(file);
  });
}

async function encodeImageAtScale(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number,
): Promise<{ dataUrl: string; blob: Blob }> {
  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode compressed image.'))),
      'image/jpeg',
      quality,
    );
  });
  return { dataUrl, blob };
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 1080,
  quality = 0.82,
): Promise<{ dataUrl: string; blob: Blob }> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = new Image();
  img.src = rawUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Unsupported image format. Please use JPG, PNG, or WebP.'));
  });

  const attempts: Array<[number, number]> = [
    [maxDimension, quality],
    [maxDimension, 0.68],
    [Math.min(maxDimension, 840), 0.62],
    [Math.min(maxDimension, 640), 0.55],
    [480, 0.5],
  ];

  let latest = await encodeImageAtScale(img, attempts[0][0], attempts[0][1]);
  for (let i = 1; i < attempts.length && latest.dataUrl.length > 340000; i += 1) {
    latest = await encodeImageAtScale(img, attempts[i][0], attempts[i][1]);
  }
  return latest;
}

export async function uploadPrivateMedia(
  file: File,
  folder: 'avatars' | 'covers' | 'chat' | 'gallery' | 'stories' | 'rooms',
  uid: string,
): Promise<{ url: string; mediaType: 'image' | 'video' }> {
  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/');

  if (!isImage && !isVideo) {
    throw new Error('Please choose a valid image or video file.');
  }

  if (isImage) {
    const maxDim = folder === 'avatars' ? 512 : 1080;
    const { dataUrl, blob } = await compressImageToDataUrl(file, maxDim, 0.82);

    try {
      const storageRef = ref(storage, `ma2/${folder}/${uid}_${Date.now()}.jpg`);
      const uploadTask = uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
      const url = await Promise.race([
        uploadTask.then((snap) => getDownloadURL(snap.ref)),
        new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 3000)),
      ]);
      return { url, mediaType: 'image' };
    } catch {
      const maxStr = folder === 'avatars' ? 340000 : 580000;
      if (dataUrl.length > maxStr) {
        throw new Error('Image is too large even after compression. Try a smaller photo.');
      }
      return { url: dataUrl, mediaType: 'image' };
    }
  }

  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Video files must be 25 MB or smaller.');
  }

  try {
    const ext = file.name.split('.').pop() || 'mp4';
    const storageRef = ref(storage, `ma2/${folder}/${uid}_${Date.now()}.${ext}`);
    const uploadTask = uploadBytes(storageRef, file, { contentType: file.type || 'video/mp4' });
    const url = await Promise.race([
      uploadTask.then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 6000)),
    ]);
    return { url, mediaType: 'video' };
  } catch {
    if (file.size <= 450000) {
      const dataUrl = await readFileAsDataUrl(file);
      return { url: dataUrl, mediaType: 'video' };
    }
    throw new Error(
      'Large video upload requires Firebase Storage rules to be enabled, or choose a short clip under 450 KB.',
    );
  }
}

export async function uploadVoiceNote(blob: Blob, uid: string): Promise<string> {
  try {
    const storageRef = ref(storage, `ma2/audio/${uid}_${Date.now()}.webm`);
    const uploadTask = uploadBytes(storageRef, blob, { contentType: blob.type || 'audio/webm' });
    const url = await Promise.race([
      uploadTask.then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 3500)),
    ]);
    return url;
  } catch {
    const dataUrl = await readFileAsDataUrl(blob);
    if (dataUrl.length > 580000) {
      throw new Error('Voice clip is too long for inline fallback. Keep clips under ~25 seconds.');
    }
    return dataUrl;
  }
}

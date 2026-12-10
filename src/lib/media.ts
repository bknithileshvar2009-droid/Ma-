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
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);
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
  targetLimit = 300000,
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
    [Math.min(maxDimension, 720), 0.72],
    [Math.min(maxDimension, 512), 0.64],
    [Math.min(maxDimension, 400), 0.56],
    [320, 0.48],
    [240, 0.44],
  ];

  let latest = await encodeImageAtScale(img, attempts[0][0], attempts[0][1]);
  for (let i = 1; i < attempts.length && latest.dataUrl.length > targetLimit; i += 1) {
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
    const maxDim = folder === 'avatars' ? 420 : 1080;
    const limit = folder === 'avatars' ? 290000 : 560000;
    const { dataUrl, blob } = await compressImageToDataUrl(file, maxDim, 0.82, limit);

    try {
      const storageRef = ref(storage, `ma2/${folder}/${uid}_${Date.now()}.jpg`);
      const uploadTask = uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
      const url = await Promise.race([
        uploadTask.then((snap) => getDownloadURL(snap.ref)),
        new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 2500)),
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

export async function uploadWorkspaceFile(
  file: File,
  uid: string,
): Promise<{ url: string; fileName: string }> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Workspace files must be 12 MB or smaller.');
  }

  if (file.type.startsWith('image/')) {
    const { dataUrl, blob } = await compressImageToDataUrl(file, 1200, 0.82);
    try {
      const storageRef = ref(storage, `ma2/workspace/${uid}_${Date.now()}.jpg`);
      const uploadTask = uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
      const url = await Promise.race([
        uploadTask.then((snap) => getDownloadURL(snap.ref)),
        new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 3500)),
      ]);
      return { url, fileName: file.name };
    } catch {
      if (dataUrl.length > 580000) {
        throw new Error('Compressed image exceeds inline storage limit. Choose a smaller image.');
      }
      return { url: dataUrl, fileName: file.name };
    }
  }

  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(storage, `ma2/workspace/${uid}_${Date.now()}_${safeName}`);
    const uploadTask = uploadBytes(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    const url = await Promise.race([
      uploadTask.then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 4500)),
    ]);
    return { url, fileName: file.name };
  } catch {
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl.length > 600000) {
      throw new Error('File exceeds 450 KB inline fallback limit when Storage is disabled.');
    }
    return { url: dataUrl, fileName: file.name };
  }
}

export async function uploadChatDocument(
  file: File,
  uid: string,
): Promise<{ url: string; fileName: string }> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Documents must be 12 MB or smaller.');
  }

  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(storage, `ma2/chat_docs/${uid}_${Date.now()}_${safeName}`);
    const uploadTask = uploadBytes(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    const url = await Promise.race([
      uploadTask.then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 4500)),
    ]);
    return { url, fileName: file.name.slice(0, 160) };
  } catch {
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl.length > 580000) {
      throw new Error('Document exceeds 420 KB inline limit when Firebase Storage is unavailable.');
    }
    return { url: dataUrl, fileName: file.name.slice(0, 160) };
  }
}

export async function uploadCallRecording(
  blob: Blob,
  kind: 'audio' | 'video',
  uid: string,
): Promise<{ url: string; fileName: string; storageMode: 'storage' | 'inline' }> {
  const mime = blob.type || (kind === 'video' ? 'video/webm' : 'audio/webm');
  const ext = mime.includes('mp4') ? 'mp4' : 'webm';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `ma2-call-${kind}-${stamp}.${ext}`;

  if (blob.size > 35 * 1024 * 1024) {
    throw new Error('Recording exceeds 35 MB limit. Please download locally instead.');
  }

  try {
    const storageRef = ref(storage, `ma2/call_recordings/${uid}_${Date.now()}.${ext}`);
    const uploadTask = uploadBytes(storageRef, blob, { contentType: mime });
    const url = await Promise.race([
      uploadTask.then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage-timeout')), 8000)),
    ]);
    return { url, fileName, storageMode: 'storage' };
  } catch {
    const dataUrl = await readFileAsDataUrl(blob);
    if (dataUrl.length > 630000) {
      throw new Error(
        'Recording exceeds 450 KB inline fallback when Firebase Storage rules are disabled. Use "Download Copy" to save this file locally.',
      );
    }
    return { url: dataUrl, fileName, storageMode: 'inline' };
  }
}


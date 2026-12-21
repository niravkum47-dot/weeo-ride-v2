/**
 * Silently captures a quick front-camera JPEG frame for Stealth SOS / Emergency SOS.
 * Never throws or blocks if camera permission is denied or unavailable.
 */
export async function captureSilentFrontSnapshot(timeoutMs = 1600) {
  if (!navigator?.mediaDevices?.getUserMedia) {
    return null;
  }
  let stream = null;
  try {
    const mediaPromise = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
      audio: false,
    });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('cam_timeout')), timeoutMs)
    );
    stream = await Promise.race([mediaPromise, timeoutPromise]);
    const video = document.createElement('video');
    video.setAttribute('playsinline', 'true');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    // Wait briefly for auto-exposure
    await new Promise((r) => setTimeout(r, 240));

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 420;
    canvas.height = video.videoHeight || 315;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    return dataUrl;
  } catch {
    return null;
  } finally {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
  }
}

/**
 * Captures 3 rapid frames from an already-mounted <video> element for
 * multi-frame anti-spoofing liveness & OpenCV SFace 128-D verification.
 */
export async function captureBurstFramesFromVideo(videoEl, count = 3, intervalMs = 220) {
  if (!videoEl) return [];
  const frames = [];
  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth || 480;
  canvas.height = videoEl.videoHeight || 360;
  const ctx = canvas.getContext('2d');

  for (let i = 0; i < count; i += 1) {
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL('image/jpeg', 0.82));
    if (i < count - 1) {
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
  return frames;
}

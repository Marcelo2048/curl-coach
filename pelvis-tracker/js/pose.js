// Cámara real + MediaPipe Pose Landmarker (Tasks Vision).
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const modelUrl = type => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${type}/float16/1/pose_landmarker_${type}.task`;

export async function openCamera(video, facingMode) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no da acceso a la cámara (se necesita https o localhost).');
  video.srcObject?.getTracks().forEach(t => t.stop());
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  await video.play();
}

export async function createDetector(type) {
  const { FilesetResolver, PoseLandmarker, DrawingUtils } = await import(CDN + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(CDN + '/wasm');
  const make = delegate => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelUrl(type), delegate },
    runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.6, minPosePresenceConfidence: 0.6, minTrackingConfidence: 0.6,
  });
  let landmarker;
  try { landmarker = await make('GPU'); }
  catch { landmarker = await make('CPU'); }
  return { landmarker, PoseLandmarker, DrawingUtils };
}

export type CameraError = 'denied' | 'missing' | 'busy' | 'insecure' | 'other';

export class CameraFailure extends Error {
  kind: CameraError;
  constructor(kind: CameraError, message: string) { super(message); this.kind = kind; }
}

export const CAMERA_ERROR_TEXT: Record<CameraError, string> = {
  denied: 'The camera is blocked. Allow it in the address bar and try again, or play with mouse or touch right now.',
  missing: 'No camera found. You can play with mouse or touch right now.',
  busy: 'Another app is using the camera. Close it and try again, or play with mouse or touch.',
  insecure: 'The browser only allows the camera on a secure page. Open the https address, or play with mouse or touch.',
  other: 'The camera did not start. You can try again, or play with mouse or touch.',
};

export function cameraErrorKind(name: string): CameraError {
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'other';
}

/** The video stays in this <video> element. It is never recorded or sent anywhere. */
export class Camera {
  video: HTMLVideoElement;
  facing: 'user' | 'environment' = 'user';
  onEnded: (() => void) | null = null;
  /** Tests can replace the source with a canvas stream. */
  source: ((facing: 'user' | 'environment') => Promise<MediaStream>) | null = null;
  private stream: MediaStream | null = null;

  constructor(video: HTMLVideoElement) { this.video = video; }

  get active() { return !!this.stream; }

  async open(facing: 'user' | 'environment' = this.facing) {
    this.close();
    if (!this.source && !navigator.mediaDevices?.getUserMedia) {
      throw new CameraFailure(window.isSecureContext ? 'missing' : 'insecure', 'getUserMedia is not available');
    }
    try {
      this.stream = this.source ? await this.source(facing) : await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 640x480 is plenty for the model. 30 fps leaves the sensor more time for light than 60.
        video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    } catch (e) {
      const err = e as DOMException;
      throw new CameraFailure(cameraErrorKind(err.name), err.message);
    }
    this.facing = facing;
    const track = this.stream.getVideoTracks()[0];
    // A laptop has one camera whatever we ask for: trust what we really got.
    const real = track?.getSettings().facingMode;
    if (real === 'user' || real === 'environment') this.facing = real;
    track?.addEventListener('ended', () => { this.close(); this.onEnded?.(); });
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}

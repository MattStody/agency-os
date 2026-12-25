/** Reads dimensions/duration in the browser (from a File or a URL), so no server media tools are needed. */
export function probeMedia(src: File | string, type: string): Promise<{ w?: number; h?: number; dur?: number }> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  return new Promise((resolve) => {
    const done = (v: { w?: number; h?: number; dur?: number }) => {
      if (typeof src !== "string") URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done({}), 15000);
    if (type.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => {
        clearTimeout(timer);
        done({ w: v.videoWidth || undefined, h: v.videoHeight || undefined, dur: Number.isFinite(v.duration) ? v.duration : undefined });
      };
      v.onerror = () => (clearTimeout(timer), done({}));
      v.src = url;
    } else {
      const img = new Image();
      img.onload = () => (clearTimeout(timer), done({ w: img.naturalWidth, h: img.naturalHeight }));
      img.onerror = () => (clearTimeout(timer), done({}));
      img.src = url;
    }
  });
}

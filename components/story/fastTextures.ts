import * as THREE from "three";

/**
 * Decode every image texture off the main thread.
 *
 * THREE.TextureLoader hands the GPU an <img>, which the browser decodes
 * synchronously the moment it's uploaded: a 2k JPEG can freeze a frame for
 * tens of milliseconds, and a room full of them for seconds. An ImageBitmap is
 * decoded in the background before it arrives, so the upload is just a copy.
 *
 * This swaps TextureLoader.load for an ImageBitmap-backed version (drei's
 * useTexture and our own loaders all go through it). Browsers without
 * createImageBitmap keep the original.
 */
if (typeof createImageBitmap !== "undefined" && !(THREE.TextureLoader.prototype as { __fast?: boolean }).__fast) {
  const original = THREE.TextureLoader.prototype.load;
  const bitmaps = new THREE.ImageBitmapLoader();
  // ImageBitmaps ignore texture.flipY, so flip while decoding instead
  bitmaps.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });

  THREE.TextureLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    if (url.startsWith("data:") || url.startsWith("blob:")) return original.call(this, url, onLoad, onProgress, onError);
    const texture = new THREE.Texture();
    texture.flipY = false;
    bitmaps.setCrossOrigin(this.crossOrigin);
    bitmaps.setPath(this.path);
    bitmaps.setRequestHeader(this.requestHeader);
    bitmaps.manager = this.manager;
    bitmaps.load(
      url,
      (bitmap) => {
        texture.image = bitmap;
        texture.needsUpdate = true;
        onLoad?.(texture);
      },
      onProgress,
      onError,
    );
    return texture;
  };
  (THREE.TextureLoader.prototype as { __fast?: boolean }).__fast = true;
}

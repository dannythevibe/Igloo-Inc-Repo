import * as THREE from "three";
import { LEAN } from "./quality";

/** A model texture of 1024² or more, redrawn at half size (phones: see LEAN below). */
function halfCanvas(img: CanvasImageSource & { width: number; height: number }) {
  if (img.width * img.height < 1024 * 1024) return null;
  const c = document.createElement("canvas");
  c.width = img.width >> 1;
  c.height = img.height >> 1;
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function halved(t: THREE.Texture) {
  const c = t.image && halfCanvas(t.image);
  if (c) {
    t.image = c;
    t.needsUpdate = true;
  }
  return t;
}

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
    if (url.startsWith("data:") || url.startsWith("blob:"))
      return original.call(this, url, LEAN && url.startsWith("blob:") ? (t) => onLoad?.(halved(t)) : onLoad, onProgress, onError);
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

/**
 * Phones (LEAN): the models' own textures (cars, people, plants, props: the images packed
 * inside each .glb, which three decodes through ImageBitmapLoader) arrive at half size, a
 * quarter of the memory. iOS Safari closes a page that holds too much, which leaves it
 * blank; on a phone screen the halved textures look the same. Baked light and the room
 * textures have their own smaller files (see bakedAO.ts, quality.ts).
 */
const MODEL_IMAGE = /^blob:|\/assets\/(people|vehicles|models|props)\//;
if (LEAN && typeof createImageBitmap !== "undefined" && !(THREE.ImageBitmapLoader.prototype as { __lean?: boolean }).__lean) {
  const load = THREE.ImageBitmapLoader.prototype.load;
  THREE.ImageBitmapLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const full = (this.path || "") + url;
    if (!MODEL_IMAGE.test(full)) return load.call(this, url, onLoad, onProgress, onError);
    return load.call(
      this,
      url,
      (bitmap) => {
        // 1024² and up: drawn at half size (smaller textures are left alone); a canvas
        // uploads exactly as the bitmap would (the same orientation, flipY untouched)
        onLoad?.((halfCanvas(bitmap) ?? bitmap) as ImageBitmap);
      },
      onProgress,
      onError,
    );
  };
  (THREE.ImageBitmapLoader.prototype as { __lean?: boolean }).__lean = true;
}

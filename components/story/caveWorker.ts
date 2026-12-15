import { bouldersGeometry, grainData, rockGeometry } from "./caveGeo";

/** Builds the cavern off the main thread (see caveGeo.ts) and hands back the raw arrays. */
type Geo = ReturnType<typeof rockGeometry>;
const pack = (g: Geo) => ({
  position: g.attributes.position.array as Float32Array,
  normal: g.attributes.normal.array as Float32Array,
  color: g.attributes.color.array as Float32Array,
  index: g.index ? Uint32Array.from(g.index.array) : null,
});
self.onmessage = () => {
  const rock = pack(rockGeometry());
  const boulders = pack(bouldersGeometry());
  const grain = grainData();
  const buffers = [rock.position.buffer, rock.normal.buffer, rock.color.buffer, boulders.position.buffer, boulders.normal.buffer, boulders.color.buffer, grain.data.buffer];
  if (rock.index) buffers.push(rock.index.buffer);
  (self as unknown as Worker).postMessage({ rock, boulders, grain }, buffers as Transferable[]);
};

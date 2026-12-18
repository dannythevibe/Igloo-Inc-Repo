/** Every loadable file under public/ as [path, bytes], built by vite.config.ts. */
declare module "virtual:asset-manifest" {
  const files: [string, number][];
  export default files;
}
